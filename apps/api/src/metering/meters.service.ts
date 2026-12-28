import { inject } from "@needle-di/core";
import { or } from "@prisma/orm-postgres/orm-client";
import { localDay } from "../catalog/catalog.service.ts";
import { type Database, json, mustExist, type Tx } from "../db/client.ts";
import type { MeterKind } from "../db/enums.ts";
import { isUniqueViolation } from "../db/errors.ts";
import { DB } from "../di.ts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../http/errors.ts";
import { ownedAccounts } from "../leasing/units.service.ts";
import { addMonths, monthOf } from "./calendar.ts";
import { dailyUse, estimateNextMonth, monthlyUse, type Tariff } from "./consumption.ts";
import type { HourlyFile } from "./hourly-file.ts";

/**
 * The electricity and water of a Unit, as the Person who uses them keeps it. A Meter belongs to
 * that Person and nobody else can read it: neither the Organization, nor the Landlord, nor whoever
 * takes over their account. No Audit Record mentions it (ADR 0025).
 */
export class MetersService {
  constructor(private readonly db: Database = inject(DB)) {}

  async mine(personId: string, now = new Date()) {
    // One month more than what is shown, for the readings and hours at its edge.
    const since = `${addMonths(monthOf(now.toISOString()), -13)}-01`;
    const meters = await this.db.orm.public.Meters.where({ personId })
      .include("unit", (r) =>
        r.select("id", "name").include("building", (r) => r.select("id", "name", "timeZone")),
      )
      .include("readings", (r) => r.select("day", "amount").orderBy((r) => r.day.asc()))
      .include("hours", (r) =>
        r
          .where((r) => r.day.gte(since))
          .select("day", "amounts")
          .orderBy((r) => r.day.asc()),
      )
      .orderBy([(r) => r.unitId.asc(), (r) => r.kind.asc()])
      .all();
    return meters.map(({ id, kind, unit, tariff: stored, readings, hours }) => {
      const { timeZone, ...building } = unit!.building!;
      const today = localDay(timeZone, now);
      const tariff = stored as unknown as Tariff | null;
      const use = dailyUse(hours, readings);
      return {
        id,
        kind,
        unit: { id: unit!.id, name: unit!.name, building },
        tariff,
        readings: readings.toReversed(),
        hoursUntil: hours.at(-1)?.day ?? null,
        months: monthlyUse(use, today),
        estimate: estimateNextMonth({ kind, use, tariff, today, timeZone }),
      };
    });
  }

  /** Only whoever holds the Unit now, as its owner or its lessee, can add one. */
  async create(personId: string, unitId: string, kind: MeterKind, now = new Date()) {
    const unit = await this.db.orm.public.Units.where({ id: unitId })
      .select("organizationId", "ownerAccountId")
      .include("building", (r) => r.select("timeZone"))
      .first();
    if (!unit) throw new ForbiddenException();
    const accounts = await ownedAccounts(this.db, personId);
    const owns = unit.ownerAccountId !== null && accounts.includes(unit.ownerAccountId);
    if (!owns) {
      const today = localDay(unit.building!.timeZone, now);
      const lease = await this.db.orm.public.Leases.where({ unitId })
        .where((r) => r.lesseeAccountId.in(accounts))
        .where((r) => or(r.endedOn.isNull(), r.endedOn.gte(today)))
        .select("id")
        .first();
      // The same answer for a Unit that is not there and one that is not theirs.
      if (!lease) throw new ForbiddenException();
    }
    try {
      const { id } = await this.db.orm.public.Meters.create({
        organizationId: unit.organizationId,
        unitId,
        personId,
        kind,
      });
      return { id };
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException("You already have this meter");
      throw error;
    }
  }

  async remove(personId: string, meterId: string) {
    await this.find(personId, meterId);
    await this.db.orm.public.Meters.where({ id: meterId }).deleteAndCount();
  }

  async setTariff(personId: string, meterId: string, tariff: Tariff) {
    const { kind } = await this.find(personId, meterId);
    const { flatPrice, valleyPrice, powerKw, powerPrice, powerValleyPrice } = tariff;
    const electric = [flatPrice, valleyPrice, powerKw, powerPrice, powerValleyPrice];
    if (kind === "water" && electric.some((value) => value != null))
      throw new BadRequestException("Water has one price and no contracted power");
    if ((flatPrice == null) !== (valleyPrice == null))
      throw new BadRequestException("Give both the flat and the valley price, or neither");
    mustExist(
      await this.db.orm.public.Meters.where({ id: meterId }).updateFirst({
        tariff: json({ ...tariff }),
      }),
    );
  }

  /** Records what the Meter showed at the start of a day, in place of what that day had. */
  async addReading(
    personId: string,
    meterId: string,
    reading: { day: string; amount: number },
    now = new Date(),
  ) {
    await this.find(personId, meterId);
    await this.db.transaction(async (tx) => {
      await this.lock(tx, meterId, reading.day, now);
      const others = await tx.orm.public.MeterReadings.where({ meterId })
        .where((r) => r.day.neq(reading.day))
        .all();
      const goesBack = others.some(({ day, amount }) =>
        day < reading.day ? amount > reading.amount : amount < reading.amount,
      );
      if (goesBack)
        throw new ConflictException("A meter never goes back: check the readings around this day");
      await tx.orm.public.MeterReadings.upsert({
        create: { meterId, ...reading },
        update: { amount: reading.amount },
        conflictOn: ["meterId", "day"],
      });
    });
  }

  async removeReading(personId: string, meterId: string, day: string) {
    await this.find(personId, meterId);
    const removed = await this.db.orm.public.MeterReadings.where({ meterId, day }).deleteAndCount();
    if (removed === 0) throw new NotFoundException("Reading not found");
  }

  /** Before reading megabytes from someone who cannot write here. */
  async assertTakesHours(personId: string, meterId: string) {
    const { kind } = await this.find(personId, meterId);
    if (kind !== "electricity")
      throw new BadRequestException("Only electricity has files of hourly consumption");
  }

  /** Keeps the days of a file, in place of the same days of an earlier one. */
  async saveHours(personId: string, meterId: string, file: HourlyFile, now = new Date()) {
    await this.assertTakesHours(personId, meterId);
    const days = [...file.days.keys()].sort();
    const [from, to] = [days[0], days.at(-1)];
    if (!from || !to) throw new BadRequestException("No day of the file has all its hours");
    await this.db.transaction(async (tx) => {
      await this.lock(tx, meterId, to, now);
      await tx.orm.public.MeterHours.where({ meterId })
        .where((r) => r.day.in(days))
        .deleteAndCount();
      await tx.orm.public.MeterHours.createAndCount(
        days.map((day) => ({ meterId, day, amounts: file.days.get(day)! })),
      );
    });
    return { days: days.length, incomplete: file.incomplete, from, to };
  }

  /** Everything recorded, for the Person to take away. */
  async recorded(personId: string, meterId: string) {
    const { kind } = await this.find(personId, meterId);
    const [hours, readings] = await Promise.all([
      this.db.orm.public.MeterHours.where({ meterId })
        .orderBy((r) => r.day.asc())
        .all(),
      this.db.orm.public.MeterReadings.where({ meterId })
        .orderBy((r) => r.day.asc())
        .all(),
    ]);
    return { kind, hours, readings };
  }

  /** The same answer for a Meter that is not there and one of someone else. */
  private async find(personId: string, meterId: string) {
    const meter = await this.db.orm.public.Meters.where({ id: meterId, personId })
      .select("id", "kind")
      .first();
    if (!meter) throw new NotFoundException("Meter not found");
    return meter;
  }

  /** One change at a time for each Meter, and none about days to come. */
  private async lock(tx: Tx, meterId: string, day: string, now: Date) {
    const meter = await tx.orm.public.Meters.where({ id: meterId }).forUpdate().first();
    if (!meter) throw new NotFoundException("Meter not found");
    const unit = await tx.orm.public.Units.whereUnique({ id: meter.unitId })
      .include("building", (r) => r.select("timeZone"))
      .firstOrThrow();
    if (day > localDay(unit.building!.timeZone, now))
      throw new BadRequestException("The day has not come yet");
  }
}

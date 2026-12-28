import { z } from "zod";
import { METER_KINDS } from "../db/enums.ts";
import { type Route, route, strict } from "../http/router.ts";
import { cents, day, uuid } from "../http/schemas.ts";
import { readUpload } from "../leasing/expense-document.ts";
import { toCsv } from "../reports/csv.ts";
import { readHourlyFile } from "./hourly-file.ts";
import type { MetersService } from "./meters.service.ts";

const price = z.number().min(0).max(1_000);
const optionalPrice = price.nullable().optional();

const tariff = strict({
  unitPrice: price.meta({
    description: "Euros per kWh or m³ without taxes; the peak price when there are three",
  }),
  flatPrice: optionalPrice,
  valleyPrice: optionalPrice,
  powerKw: z.number().min(0).max(1_000).nullable().optional(),
  powerPrice: optionalPrice.meta({ description: "Euros per kW and day, peak period" }),
  powerValleyPrice: optionalPrice.meta({ description: "Euros per kW and day, valley period" }),
  fixedMonthlyCents: cents.nullable().optional(),
  vatPercent: z.number().min(0).max(100),
});

const METERS = "/me/meters";
const meterParams = z.object({ meterId: uuid });

/** None takes an Organization: a Meter is only its Person's. */
export function metersRoutes(meters: MetersService): Route[] {
  return [
    route({
      method: "GET",
      path: METERS,
      handler: ({ session }) => meters.mine(session.user.id),
    }),
    route({
      method: "POST",
      path: METERS,
      body: strict({ unitId: uuid, kind: z.enum(METER_KINDS) }),
      handler: ({ body, session }) => meters.create(session.user.id, body.unitId, body.kind),
    }),
    route({
      method: "DELETE",
      path: `${METERS}/:meterId`,
      status: 204,
      params: meterParams,
      handler: ({ params, session }) => meters.remove(session.user.id, params.meterId),
    }),
    route({
      method: "PUT",
      path: `${METERS}/:meterId/tariff`,
      status: 204,
      params: meterParams,
      body: tariff,
      handler: ({ params, body, session }) =>
        meters.setTariff(session.user.id, params.meterId, body),
    }),
    route({
      method: "POST",
      path: `${METERS}/:meterId/readings`,
      status: 204,
      params: meterParams,
      body: strict({
        day,
        amount: z
          .int()
          .min(0)
          .max(2_000_000_000)
          .meta({ description: "What the meter shows, in Wh or litres" }),
      }),
      handler: ({ params, body, session }) =>
        meters.addReading(session.user.id, params.meterId, body),
    }),
    route({
      method: "DELETE",
      path: `${METERS}/:meterId/readings/:day`,
      status: 204,
      params: meterParams.extend({ day }),
      handler: ({ params, session }) =>
        meters.removeReading(session.user.id, params.meterId, params.day),
    }),
    route({
      method: "PUT",
      path: `${METERS}/:meterId/hours`,
      params: meterParams,
      upload: ["text/csv"],
      handler: async ({ params, session, request }) => {
        await meters.assertTakesHours(session.user.id, params.meterId);
        const file = readHourlyFile(await readUpload(request));
        return meters.saveHours(session.user.id, params.meterId, file);
      },
    }),
    route({
      method: "GET",
      path: `${METERS}/:meterId/data.csv`,
      params: meterParams,
      handler: async ({ params, session }) => {
        const { kind, hours, readings } = await meters.recorded(session.user.id, params.meterId);
        const unit = kind === "electricity" ? "kWh" : "m3";
        const csv = toCsv(
          ["day", "hour", `consumption_${unit}`, `reading_${unit}`],
          [
            ...hours.flatMap(({ day, amounts }) =>
              amounts.map((amount, hour) => [day, hour + 1, amount / 1_000, null]),
            ),
            ...readings.map(({ day, amount }) => [day, null, null, amount / 1_000]),
          ],
        );
        return new Response(csv, {
          headers: {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": `attachment; filename="${kind}.csv"`,
            "cache-control": "private, no-store",
          },
        });
      },
    }),
  ];
}

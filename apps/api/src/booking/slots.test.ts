import { expect, it } from "vitest";
import { instantAt } from "./local-time.ts";
import { type SlotRules, startsOf, type Taken } from "./slots.ts";

const rules: SlotRules = {
  slotMinutes: 60,
  minSlots: 1,
  maxSlots: 2,
  advanceDays: 7,
  leadMinutes: 0,
  bufferMinutes: 0,
};
const at = (time: string) => new Date(`2027-03-10T${time}:00Z`);
const open = { from: at("08:00"), to: at("12:00") };
const longBefore = new Date("2027-03-09T00:00:00Z");
const taken = (from: string, blockedUntil: string, seats = 1): Taken => ({
  startsAt: at(from),
  blockedUntil: at(blockedUntil),
  seats,
});
/** `08:00 09:00/1 10:00/1`: the start, then each end with the seats left. */
const shown = (starts: ReturnType<typeof startsOf>) =>
  starts.map(({ startsAt, ends }) =>
    [
      startsAt.toISOString().slice(11, 16),
      ...ends.map((e) => `${e.endsAt.toISOString().slice(11, 16)}/${e.seatsLeft}`),
    ].join(" "),
  );

it("offers one start per slot, within the opening hours", () => {
  expect(shown(startsOf(rules, 1, open, [], longBefore))).toEqual([
    "08:00 09:00/1 10:00/1",
    "09:00 10:00/1 11:00/1",
    "10:00 11:00/1 12:00/1",
    "11:00 12:00/1",
  ]);
  // Nothing starts that could not last the minimum.
  expect(shown(startsOf({ ...rules, minSlots: 2 }, 1, open, [], longBefore))).toEqual([
    "08:00 10:00/1",
    "09:00 11:00/1",
    "10:00 12:00/1",
  ]);
});

it("leaves the buffer free on both sides of what is taken", () => {
  const buffered = { ...rules, bufferMinutes: 30 };
  // Taken 10:00 to 11:00, and until 11:30 with its buffer.
  expect(shown(startsOf(buffered, 1, open, [taken("10:00", "11:30")], longBefore))).toEqual([
    "08:00 09:00/1",
    "09:00",
    "10:00",
    "11:00",
  ]);
});

it("counts the seats of a shared resource", () => {
  const some = [taken("09:00", "10:00", 3), taken("10:00", "11:00", 5)];
  expect(shown(startsOf(rules, 5, open, some, longBefore))).toEqual([
    "08:00 09:00/5 10:00/2",
    // Until 11:00 it would meet both, and the hall is full from 10:00.
    "09:00 10:00/2",
    "10:00",
    "11:00 12:00/5",
  ]);
});

it("offers nothing too soon or too far ahead", () => {
  const soon = { ...rules, leadMinutes: 60 };
  expect(shown(startsOf(soon, 1, open, [], at("08:30")))).toEqual([
    "10:00 11:00/1 12:00/1",
    "11:00 12:00/1",
  ]);
  const near = { ...rules, advanceDays: 1 };
  expect(startsOf(near, 1, open, [], new Date("2027-03-09T09:30:00Z"))).toHaveLength(2);
});

it("turns wall-clock time into an instant, also when the clocks change", () => {
  const madrid = (day: string, time: string) => instantAt("Europe/Madrid", day, time).toISOString();
  expect(madrid("2027-01-15", "08:00")).toBe("2027-01-15T07:00:00.000Z");
  expect(madrid("2027-07-15", "08:00")).toBe("2027-07-15T06:00:00.000Z");
  // On 28 March 2027 it goes from 02:00 to 03:00; on 31 October, from 03:00 to 02:00.
  expect(madrid("2027-03-28", "01:00")).toBe("2027-03-28T00:00:00.000Z");
  expect(madrid("2027-03-28", "08:00")).toBe("2027-03-28T06:00:00.000Z");
  expect(madrid("2027-10-31", "00:30")).toBe("2027-10-30T22:30:00.000Z");
  expect(madrid("2027-10-31", "08:00")).toBe("2027-10-31T07:00:00.000Z");
  expect(instantAt("Asia/Tokyo", "2027-01-15", "00:00").toISOString()).toBe(
    "2027-01-14T15:00:00.000Z",
  );
});

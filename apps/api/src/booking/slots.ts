const MINUTE = 60_000;

export interface SlotRules {
  slotMinutes: number;
  minSlots: number;
  maxSlots: number;
  advanceDays: number;
  leadMinutes: number;
  bufferMinutes: number;
}

export interface Taken {
  startsAt: Date;
  /** Its end plus the buffer of the Service. */
  blockedUntil: Date;
  seats: number;
}

/** The first and last instant at which a Reservation made now may start. */
export const bookableRange = (rules: SlotRules, now: Date) => ({
  first: new Date(now.getTime() + rules.leadMinutes * MINUTE),
  last: new Date(now.getTime() + rules.advanceDays * 86_400_000),
});

/**
 * The times at which a Resource could be reserved while the Building is open, one per slot since it
 * opens. Each says how long it can last and the seats left; without any end, somebody has it.
 */
export function startsOf(
  rules: SlotRules,
  capacity: number,
  open: { from: Date; to: Date },
  taken: Taken[],
  now: Date,
) {
  const { first, last } = bookableRange(rules, now);
  const slot = rules.slotMinutes * MINUTE;
  const starts: { startsAt: Date; ends: { endsAt: Date; seatsLeft: number }[] }[] = [];
  for (
    let start = open.from.getTime();
    start + rules.minSlots * slot <= open.to.getTime();
    start += slot
  ) {
    if (start < first.getTime() || start > last.getTime()) continue;
    const ends: { endsAt: Date; seatsLeft: number }[] = [];
    for (let slots = rules.minSlots; slots <= rules.maxSlots; slots++) {
      const end = start + slots * slot;
      if (end > open.to.getTime()) break;
      // The same overlap that booking looks for, buffer included.
      const blockedUntil = end + rules.bufferMinutes * MINUTE;
      const used = taken
        .filter((r) => r.startsAt.getTime() < blockedUntil && r.blockedUntil.getTime() > start)
        .reduce((sum, r) => sum + r.seats, 0);
      if (used >= capacity) break;
      ends.push({ endsAt: new Date(end), seatsLeft: capacity - used });
    }
    starts.push({ startsAt: new Date(start), ends });
  }
  return starts;
}

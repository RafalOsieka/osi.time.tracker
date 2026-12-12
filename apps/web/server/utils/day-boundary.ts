import { Temporal } from 'temporal-polyfill';

export type DayBoundary = { from: Date; to: Date };

/** The `[from, to)` instants of one local day in the user's stored timezone (ADR-0006). */
export function computeDayBoundary(date: string, timeZone: string): DayBoundary {
  const day = Temporal.PlainDate.from(date);
  // Each bound is a day's first local instant, so a day that starts after midnight still ends
  // where the next one starts.
  const start = day.toZonedDateTime(timeZone);
  const end = day.add({ days: 1 }).toZonedDateTime(timeZone);
  return {
    from: new Date(start.epochMilliseconds),
    to: new Date(end.epochMilliseconds),
  };
}

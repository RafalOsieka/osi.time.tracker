/**
 * The one long form of a calendar day, shared by the Timer view's day headings, the Remote sync
 * stepper and the issue picker: "sobota, 7 listopada 2026" / "Saturday, November 7, 2026", or
 * without the weekday "7 listopada 2026". With `currentYear` (the user's year today), a day of that
 * year leaves the year out: "Saturday, November 7". The locale decides the case: Polish writes
 * weekdays lower-case, and a heading or a stepper capitalises the day with `standaloneDate`.
 * `dayKey` is a `YYYY-MM-DD` calendar date, so it is formatted in UTC: the user's timezone already
 * decided which day it is.
 */
export function formatDayHeading(
  dayKey: string,
  locale: string,
  { weekday = true, currentYear }: { weekday?: boolean; currentYear?: number } = {},
): string {
  const sameYear = currentYear !== undefined && Number(dayKey.slice(0, 4)) === currentYear;
  return new Date(`${dayKey}T12:00:00Z`).toLocaleDateString(locale, {
    weekday: weekday ? 'long' : undefined,
    year: sameYear ? undefined : 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

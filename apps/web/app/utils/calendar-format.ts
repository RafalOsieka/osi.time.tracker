const DAYS_PER_WEEK = 7;

/** January 2024 opens on a Monday, so its day `n` falls on ISO weekday `n`. */
const WEEK_YEAR = 2024;

const plain = (text: string) => text.replaceAll(/\p{Space_Separator}/gu, ' ');

const instant = (date: string) => new Date(`${date}T00:00:00Z`);

/**
 * Formats what has no timezone: calendar dates (`YYYY-MM-DD`) and weekdays. The
 * format runs in UTC, so a date stays on its day. ICU versions disagree on the kind of space they
 * put in, so every space becomes a plain one and the server renders the same text as the browser.
 */
export function calendarFormat(locale: string, options: Intl.DateTimeFormatOptions) {
  const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  return {
    date: (date: string) => plain(format.format(instant(date))),
    range: (first: string, last: string) =>
      plain(format.formatRange(instant(first), instant(last))),
    /** An ISO weekday, 1 for Monday. */
    weekday: (isoWeekday: number) => plain(format.format(Date.UTC(WEEK_YEAR, 0, isoWeekday))),
  };
}

/**
 * A formatted date that stands alone (a heading, a stepper, a popover title, a field value) starts
 * with a capital letter, though Polish writes weekdays and months lower-case ("sobota, 5 grudnia"
 * becomes "Sobota, 5 grudnia"). A date inside a sentence keeps the locale's case.
 */
export function standaloneDate(text: string, locale: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

const WEEKDAY_AXIS_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

/**
 * The message key of an ISO weekday's label on a heatmap's axis. The catalogs name them because
 * Polish axes take the calendar's two letters ("pn", "nd"), where `Intl`'s short form ("niedz.")
 * crowds the first column; a popover title keeps the `Intl` form.
 */
export function weekdayAxisKey(isoWeekday: number) {
  const key = WEEKDAY_AXIS_KEYS[isoWeekday - 1];
  if (!key) {
    throw new RangeError(`Not an ISO weekday: ${isoWeekday}`);
  }
  return `dashboard.heatmap.weekdayAxis.${key}` as const;
}

/** The ISO weekdays of a week that opens on `firstDayOfWeek`, in order. */
export function weekdaysFrom(firstDayOfWeek: number): Array<number> {
  return Array.from(
    { length: DAYS_PER_WEEK },
    (_, offset) => ((firstDayOfWeek - 1 + offset) % DAYS_PER_WEEK) + 1,
  );
}

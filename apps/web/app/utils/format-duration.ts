import { formatReportDuration } from './format-report-duration';

/**
 * Formats a duration given in seconds as unpadded `H:MM:SS` ("0:47:06"): the running Time entry's
 * live elapsed time, the one duration that keeps its seconds on screen. Every other duration is
 * `formatReportDuration`. Shown with tabular figures, so it doesn't jitter as it ticks.
 */
export function formatDuration(totalSeconds: number): string {
  const total = Math.max(0, Math.floor(totalSeconds));
  return `${formatReportDuration(total)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * The value of a typed duration (`DurationInput`): unpadded `H:MM`, with `:SS` only when the value
 * has leftover seconds, so an editable value is shown exactly and committing it unchanged loses
 * nothing.
 */
export function formatDurationValue(totalSeconds: number): string {
  const total = Math.max(0, Math.floor(totalSeconds));
  const seconds = total % 60;
  const hoursMinutes = formatReportDuration(total);
  return seconds === 0 ? hoursMinutes : `${hoursMinutes}:${String(seconds).padStart(2, '0')}`;
}

/** Formats a signed duration delta as `+H:MM` / `−H:MM` / `0:00`, seconds floored. */
export function formatSignedDuration(deltaSeconds: number): string {
  if (deltaSeconds === 0) {
    return formatReportDuration(0);
  }
  const sign = deltaSeconds > 0 ? '+' : '−';
  return `${sign}${formatReportDuration(Math.abs(deltaSeconds))}`;
}

/** Formats an ISO timestamp as a locale-aware time (HH:MM). */
export function formatTime(
  iso: string,
  locale: string,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone });
}

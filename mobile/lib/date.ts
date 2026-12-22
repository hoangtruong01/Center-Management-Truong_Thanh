/**
 * Date helpers that respect the device's local calendar day.
 *
 * Avoid `date.toISOString().split("T")[0]`: toISOString is UTC, so in Vietnam
 * (UTC+7) any time between 00:00 and 06:59 becomes the PREVIOUS day.
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" for the local calendar day of `date`. */
export function toLocalDateString(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * ISO timestamp at 12:00 local time on the same calendar day.
 *
 * Use when the API only cares about the day (e.g. attendance by class/date):
 * local midnight in Vietnam is 17:00 UTC of the previous day, so a server that
 * truncates to the day in UTC would pick the wrong date. Noon stays on the same
 * day for any server timezone between UTC-11 and UTC+11.
 */
export function toLocalNoonISO(date: Date): string {
  const noon = new Date(date);
  noon.setHours(12, 0, 0, 0);
  return noon.toISOString();
}

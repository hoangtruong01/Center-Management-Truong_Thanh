/** Names of the week on the schedule screens, also for a week in two months or two years. */
import { addDays } from "@/lib/home/vn-clock";

const pad = (n: number) => String(n).padStart(2, "0");

/** "Tháng 1, 2027"; "Tháng 1 - 2, 2027"; "Tháng 12, 2026 - Tháng 1, 2027". */
export function weekTitle(monday: Date): string {
  const sunday = addDays(monday, 6);
  const [from, to] = [monday.getMonth() + 1, sunday.getMonth() + 1];
  const [fromYear, toYear] = [monday.getFullYear(), sunday.getFullYear()];
  // No-break spaces: on a narrow phone the line breaks at the dash only
  if (fromYear !== toYear) return `Tháng\u00a0${from},\u00a0${fromYear} - Tháng\u00a0${to},\u00a0${toYear}`;
  return `Tháng ${from === to ? from : `${from} - ${to}`}, ${toYear}`;
}

/** "04/01 - 10/01"; with the years when they differ: "28/12/2026 - 03/01/2027". */
export function weekDaysText(monday: Date): string {
  const sunday = addDays(monday, 6);
  const withYear = monday.getFullYear() !== sunday.getFullYear();
  return [monday, sunday]
    .map((d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}${withYear ? `/${d.getFullYear()}` : ""}`)
    .join(" - ");
}

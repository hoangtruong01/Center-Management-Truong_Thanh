import type { StudentScheduleConflict } from "@/lib/stores/classes-store";

const DAY_NAMES = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];

export const dayName = (dayOfWeek: number) => DAY_NAMES[dayOfWeek] ?? `Thứ ${dayOfWeek}`;

/** "Toán 9A - Toán (Thứ 2 18:00-19:30); ..." */
export const conflictText = (conflicts: StudentScheduleConflict[]) =>
  conflicts
    .map(
      ({ className, subject, dayOfWeek, startTime, endTime }) =>
        `${className}${subject ? ` - ${subject}` : ""} (${dayName(dayOfWeek)} ${startTime}-${endTime})`,
    )
    .join("; ");

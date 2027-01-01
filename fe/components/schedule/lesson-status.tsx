import type { ReactNode } from "react";
import { Ban, CircleCheck, CircleX, Clock, FileText, type LucideIcon } from "lucide-react";
import { InlineIcon } from "@/components/ui/icon";
import { cancelledSlotLabel } from "@/lib/schedule/cancelled-slots";
import type { Lesson } from "@/lib/schedule/week-schedule";
import { cn } from "@/lib/utils";

const TONE = {
  green: "bg-green-100 text-green-600",
  amber: "bg-amber-100 text-amber-700",
  red: "bg-red-100 text-red-600",
  blue: "bg-blue-50 text-blue-700",
  gray: "bg-gray-100 text-gray-700",
};

const ATTENDANCE: Record<
  NonNullable<Lesson["attendance"]>,
  { label: string; icon: LucideIcon; tone: keyof typeof TONE }
> = {
  present: { label: "Có mặt", icon: CircleCheck, tone: "green" },
  late: { label: "Đi muộn", icon: Clock, tone: "amber" },
  absent: { label: "Vắng", icon: CircleX, tone: "red" },
  excused: { label: "Có phép", icon: FileText, tone: "blue" },
  cancelled: { label: "Nghỉ", icon: Ban, tone: "gray" },
};

/** Khung nhãn trạng thái ở cuối mỗi buổi. */
export function LessonChip({ tone = "gray", children }: { tone?: keyof typeof TONE; children: ReactNode }) {
  return (
    <div className={cn("w-full rounded-lg px-1.5 py-1.5 text-center text-xs font-semibold", TONE[tone])}>
      {children}
    </div>
  );
}

/** Kết quả điểm danh, hoặc lý do nghỉ của buổi. */
export function AttendanceChip({ lesson }: { lesson: Lesson }) {
  if (!lesson.attendance) return null;
  const { label, icon, tone } = ATTENDANCE[lesson.attendance];
  return (
    <LessonChip tone={tone}>
      <InlineIcon icon={icon} />
      {lesson.attendance === "cancelled" ? cancelledSlotLabel(lesson.cancelReason) : label}
    </LessonChip>
  );
}

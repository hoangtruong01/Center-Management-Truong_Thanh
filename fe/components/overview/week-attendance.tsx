import { Check, Clock, FileText, X, type LucideIcon } from "lucide-react";
import type { DayMark, weekMarks } from "@/lib/overview/week-marks";
import { cn } from "@/lib/utils";

const LOOK: Record<DayMark, { text: string; tone: string; icon?: LucideIcon }> = {
  present: { text: "có mặt", tone: "bg-green-100 text-green-600", icon: Check },
  late: { text: "đi muộn", tone: "bg-amber-100 text-amber-700", icon: Clock },
  absent: { text: "vắng", tone: "bg-red-100 text-red-600", icon: X },
  excused: { text: "nghỉ có phép", tone: "bg-[#f0e9ff] text-[#6d28d9]", icon: FileText },
  today: { text: "hôm nay, chưa điểm danh", tone: "bg-blue-50 text-blue-700", icon: Clock },
  none: { text: "không có điểm danh", tone: "bg-gray-100" },
};

/** Chuyên cần từ thứ Hai tới Chủ nhật, kèm một câu tổng kết. */
export default function WeekAttendance({ days, summary }: ReturnType<typeof weekMarks>) {
  return (
    <div className="px-4 pb-4 pt-1.5">
      <ul className="grid grid-cols-7 gap-1.5 text-center text-xs font-bold text-gray-600">
        {days.map(({ label, mark }) => {
          const { text, tone, icon: Glyph } = LOOK[mark];
          return (
            <li key={label} className="grid justify-items-center gap-1.5">
              <span
                aria-hidden
                className={cn("grid aspect-square w-full max-w-11 place-items-center rounded-xl", tone)}
              >
                {Glyph && <Glyph className="h-[18px] w-[18px]" strokeWidth={2.4} />}
              </span>
              {label}
              <span className="sr-only">{text}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-[13px] text-gray-600">{summary}</p>
    </div>
  );
}

import type { ReactNode } from "react";
import { WEEKDAY_LABELS } from "@/lib/schedule/week";
import { dayAnchor } from "@/lib/schedule/day-link";
import { cn } from "@/lib/utils";

interface DayColumnProps {
  /** Vị trí trong tuần, 0 là thứ Hai. */
  index: number;
  date: Date;
  isToday: boolean;
  /** Ngày đã qua. */
  isPast: boolean;
  /** Đầu cột mờ đi: ngày đã qua, hoặc hôm nay đã học xong hết. */
  dimmed?: boolean;
  children: ReactNode;
}

/** Một ngày trong lịch tuần của học sinh, phụ huynh. */
export function DayColumn({ index, date, isToday, isPast, dimmed = isPast, children }: DayColumnProps) {
  return (
    <div
      {...dayAnchor(date)}
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border-2 bg-white outline-none focus:ring-2 focus:ring-blue-500",
        isToday ? "border-blue-400 ring-2 ring-blue-100" : "border-gray-200",
      )}
    >
      <div
        className={cn(
          "px-3 py-3 text-center",
          isToday ? "bg-blue-600 text-white" : dimmed ? "bg-gray-100 text-gray-600" : "bg-gray-200 text-gray-900",
        )}
      >
        <p className="text-xs font-bold leading-tight">{WEEKDAY_LABELS[index]}</p>
        <p className="text-lg font-bold leading-tight">{date.getDate()}</p>
        {isToday && <p className="mt-0.5 text-xs">Hôm nay</p>}
        {isPast && <p className="mt-0.5 text-xs">Đã qua</p>}
      </div>
      {children}
    </div>
  );
}

export function NoLessons() {
  return (
    <div className="flex flex-1 items-center justify-center py-8 text-xs text-gray-600">Không có lịch</div>
  );
}

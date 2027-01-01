import { useEffect, useEffectEvent } from "react";
import { useSearchParams } from "next/navigation";
import { localDateKey } from "@/lib/schedule/cancelled-slots";

const PARAM = "ngay";

/** Màn Lịch mở sẵn ở đúng ngày: "/student/schedule?ngay=2026-12-28". */
export const scheduleDayHref = (path: string, day: Date) => `${path}?${PARAM}=${localDateKey(day)}`;

/** Gắn vào ô của ngày để liên kết ở trên đưa người dùng tới đó. */
export const dayAnchor = (day: Date) => ({ id: `ngay-${localDateKey(day)}`, tabIndex: -1 });

/** Cuộn và đặt con trỏ vào ô của ngày. */
export function focusDay(day: Date) {
  const box = document.getElementById(dayAnchor(day).id);
  box?.focus({ preventScroll: true });
  box?.scrollIntoView({ block: "center" });
}

/** Khi địa chỉ có ngày thì gọi `show` để đổi tuần, rồi cuộn và đặt con trỏ vào ô của ngày đó. */
export function useScheduleDayLink(show: (day: Date) => void) {
  const wanted = useSearchParams().get(PARAM);
  const showDay = useEffectEvent(show);

  useEffect(() => {
    const [year, month, date] = (wanted ?? "").split("-").map(Number);
    const day = new Date(year, month - 1, date);
    if (localDateKey(day) !== wanted) return;
    showDay(day);
    const frame = requestAnimationFrame(() => focusDay(day));
    return () => cancelAnimationFrame(frame);
  }, [wanted]);
}

/** Dùng khi lịch chỉ dựng sau khi tải xong: đặt cạnh lịch để chạy đúng lúc ô ngày đã có. */
export function ScheduleDayLink({ onShow }: { onShow: (day: Date) => void }) {
  useScheduleDayLink(onShow);
  return null;
}

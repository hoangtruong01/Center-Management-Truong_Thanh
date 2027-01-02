import { useEffect, useEffectEvent } from "react";
import { useSearchParams } from "next/navigation";
import { setUrlFilter } from "@/lib/paging/url-query";
import { localDateKey } from "@/lib/schedule/cancelled-slots";

const PARAM = "ngay";
const CHANGED_PARAM = "ngaydoi";
/** Khoảng nửa giây. */
const MAX_FRAMES = 30;

/** Màn Lịch mở sẵn ở đúng ngày: "/student/schedule?ngay=2026-12-28". */
export const scheduleDayHref = (path: string, day: Date) => `${path}?${PARAM}=${localDateKey(day)}`;

/** Như trên, dùng cho thông báo đổi lịch: màn Lịch tải lại trước khi mở ngày đó. */
export const changedDayHref = (path: string, day: Date) => `${path}?${CHANGED_PARAM}=${localDateKey(day)}`;

/** 0 giờ của ngày "2026-12-28"; null khi sai định dạng hoặc không có ngày đó. */
export function dayOfKey(key: string | null): Date | null {
  const [year, month, date] = (key ?? "").split("-").map(Number);
  const day = new Date(year, month - 1, date);
  return localDateKey(day) === key ? day : null;
}

/** Gắn vào ô của ngày để liên kết ở trên đưa người dùng tới đó. */
export const dayAnchor = (day: Date) => ({ id: `ngay-${localDateKey(day)}`, tabIndex: -1 });

/** Cuộn và đặt con trỏ vào ô của ngày; false khi ô chưa dựng. */
export function focusDay(day: Date): boolean {
  const box = document.getElementById(dayAnchor(day).id);
  if (!box) return false;
  box.focus({ preventScroll: true });
  box.scrollIntoView({ block: "center" });
  return true;
}

/** Khi địa chỉ có ngày thì gọi `show` để đổi tuần, rồi cuộn và đặt con trỏ vào ô của ngày đó. */
export function useScheduleDayLink(show: (day: Date) => void) {
  const wanted = useSearchParams().get(PARAM);
  const showDay = useEffectEvent(show);

  useEffect(() => {
    const day = dayOfKey(wanted);
    if (!day) return;
    showDay(day);
    // Tuần mới có thể dựng chậm hơn một khung hình: thử lại tới khi có ô.
    let tries = MAX_FRAMES;
    let frame = requestAnimationFrame(function find() {
      if (!focusDay(day) && --tries > 0) frame = requestAnimationFrame(find);
    });
    return () => cancelAnimationFrame(frame);
  }, [wanted]);
}

/**
 * Mở từ thông báo đổi lịch: lịch đang có là lịch cũ nên gọi `reload`, rồi chuyển sang `?ngay=` cho
 * useScheduleDayLink. Nhờ đổi đường dẫn mà bấm lại cùng thông báo vẫn mở đúng ngày.
 */
export function useChangedDayLink(reload: () => void) {
  const changed = useSearchParams().get(CHANGED_PARAM);
  const refresh = useEffectEvent(reload);

  useEffect(() => {
    if (changed === null) return;
    refresh();
    setUrlFilter({ [CHANGED_PARAM]: "", [PARAM]: changed });
  }, [changed]);
}

/** Dùng khi lịch chỉ dựng sau khi tải xong: đặt cạnh lịch để chạy đúng lúc ô ngày đã có. */
export function ScheduleDayLink({ onShow }: { onShow: (day: Date) => void }) {
  useScheduleDayLink(onShow);
  return null;
}

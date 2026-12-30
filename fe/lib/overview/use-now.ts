import { useEffect, useState } from "react";
import { useOnChange } from "@/lib/overview/use-load";
import { vnClock } from "@/lib/overview/vn-clock";
import { localDateKey } from "@/lib/schedule/cancelled-slots";

const MINUTE = 60_000;

/** Đồng hồ Việt Nam, nhảy theo từng phút và khi người dùng quay lại thẻ trình duyệt. */
export function useNow(): Date {
  const [now, setNow] = useState(() => vnClock(new Date()));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE));
    };
    const tick = () => {
      clearTimeout(timer);
      setNow(vnClock(new Date()));
      schedule();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return now;
}

/** Để trang mở qua nửa đêm thì gọi `run` để tải lại lịch của ngày mới. */
export const useOnNewDay = (now: Date, run: () => void) => useOnChange(localDateKey(now), run);

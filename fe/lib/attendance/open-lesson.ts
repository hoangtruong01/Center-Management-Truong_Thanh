import { useEffect, useEffectEvent, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { pathOf } from "@/lib/navigation";
import { isRecordId, setUrlFilter } from "@/lib/paging/url-query";
import { localDateKey, normalizeHHMM } from "@/lib/schedule/cancelled-slots";
import type { Lesson, ScheduleDay } from "@/lib/schedule/week-schedule";

/** Màn Lịch của app; thông báo nhắc điểm danh ghi "/(tabs)/schedule?classId=&date=&startTime=". */
const APP_SCREEN = "/(tabs)/schedule";

interface AskedLesson {
  classId: string;
  /** 0 giờ của ngày học. */
  date: Date;
  /** "HH:mm" */
  startTime: string;
}

function askedLesson(query: URLSearchParams): AskedLesson | null {
  const classId = query.get("classId") ?? "";
  const dateKey = query.get("date") ?? "";
  const startTime = normalizeHHMM(query.get("startTime"));
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (!isRecordId(classId) || !startTime || localDateKey(date) !== dateKey) return null;
  return { classId, date, startTime };
}

/** Lịch dạy mở đúng buổi mà thông báo nhắc điểm danh; null khi thông báo không nói về một buổi. */
export function lessonHref(link: string | undefined, role: string): string | null {
  if (role !== "teacher") return null;
  const [screen, query = ""] = (link ?? "").split("?");
  const asked = screen === APP_SCREEN && askedLesson(new URLSearchParams(query));
  if (!asked) return null;
  const params = new URLSearchParams({
    classId: asked.classId,
    date: localDateKey(asked.date),
    startTime: asked.startTime,
  });
  return `${pathOf("teacher", "schedule")}?${params}`;
}

/** Cùng lớp, cùng giờ bắt đầu; ô có cả buổi nghỉ và buổi đang mở thì lấy buổi đang mở. */
function findLesson(days: readonly ScheduleDay[], asked: AskedLesson): Lesson | undefined {
  const day = days.find((d) => localDateKey(d.date) === localDateKey(asked.date));
  const same = day?.lessons.filter(
    (l) => l.classId === asked.classId && l.startTime === asked.startTime,
  );
  return same?.find((l) => l.attendance !== "cancelled") ?? same?.[0];
}

/**
 * Đặt cạnh lịch tuần. Khi địa chỉ có buổi cần mở: gọi `onShow` để đổi tuần và tải lại, chờ tuần đó
 * tải xong (`isReady`) rồi gọi `onFound`. Địa chỉ được xoá để bấm lại cùng thông báo vẫn mở.
 */
export function LessonLink({
  days,
  isReady,
  onShow,
  onFound,
}: {
  days: readonly ScheduleDay[];
  isReady: boolean;
  onShow: (date: Date) => void;
  onFound: (lesson: Lesson | undefined, date: Date) => void;
}) {
  const query = useSearchParams().toString();
  const shown = useRef("");
  const show = useEffectEvent(onShow);
  const found = useEffectEvent((asked: AskedLesson) => onFound(findLesson(days, asked), asked.date));

  useEffect(() => {
    const asked = askedLesson(new URLSearchParams(query));
    if (!asked) {
      shown.current = "";
      return;
    }
    if (shown.current !== query) {
      shown.current = query;
      show(asked.date);
      return;
    }
    if (!isReady) return;
    setUrlFilter({ classId: "", date: "", startTime: "" });
    found(asked);
  }, [query, isReady]);

  return null;
}

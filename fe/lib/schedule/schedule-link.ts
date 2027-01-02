import { pathOf } from "@/lib/navigation";
import { changedDayHref, dayOfKey } from "@/lib/schedule/day-link";

/** Màn Lịch của app; thông báo về lịch ghi "/(tabs)/schedule", thông báo đổi lịch có thêm "?date=". */
const APP_SCREEN = "/(tabs)/schedule";

/**
 * Màn Lịch trên web cho thông báo về lịch; null khi thông báo không nói về lịch. Có `date` thì mở tuần
 * của ngày đó, ngày sai thì mở tuần này. Link của một buổi điểm danh hay một đơn nghỉ không thuộc đây.
 */
export function scheduleHref(link: string | undefined, role: string): string | null {
  if (role !== "student" && role !== "parent" && role !== "teacher") return null;
  const [screen, query = ""] = (link ?? "").split("?");
  if (screen !== APP_SCREEN) return null;
  const path = pathOf(role, "schedule");
  if (!query) return path;
  const params = new URLSearchParams(query);
  const date = params.get("date");
  if (date === null || params.has("classId") || params.has("leaveRequestId")) return null;
  return changedDayHref(path, dayOfKey(date) ?? new Date());
}

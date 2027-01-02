import { pathOf } from "@/lib/navigation";

/** Màn Lịch của app; thông báo đổi lịch, nghỉ học, học bù chỉ ghi đường dẫn này. */
const APP_SCREEN = "/(tabs)/schedule";

/** Màn Lịch trên web cho thông báo về lịch; null khi thông báo không nói về lịch. */
export function scheduleHref(link: string | undefined, role: string): string | null {
  const isMine = role === "student" || role === "parent" || role === "teacher";
  return isMine && link === APP_SCREEN ? pathOf(role, "schedule") : null;
}

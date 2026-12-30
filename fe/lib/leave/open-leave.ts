import { useSearchParams } from "next/navigation";
import { pathOf, type NavRole } from "@/lib/navigation";
import { isRecordId, setUrlFilter } from "@/lib/paging/url-query";

/** Đơn đang mở nằm trên đường dẫn, để bấm thông báo là tới đúng đơn. */
const PARAM = "leaveRequestId";

export function useOpenedLeave(): string | null {
  const id = useSearchParams().get(PARAM) ?? "";
  return isRecordId(id) ? id : null;
}

export const openLeave = (id: string) => setUrlFilter({ [PARAM]: id });
export const closeLeave = () => setUrlFilter({ [PARAM]: "" });

/** Thông báo ghi đường dẫn của app: "/(tabs)/schedule?leaveRequestId=<id>". */
export const leaveIdIn = (link: string | undefined): string | null =>
  link?.match(/[?&]leaveRequestId=([0-9a-f]{24})(?:&|$)/i)?.[1] ?? null;

const SCREEN: Partial<Record<NavRole, string>> = {
  parent: "schedule",
  teacher: "schedule",
  admin: "requests",
};

/** Màn trên web để mở đơn mà thông báo nói tới; null khi thông báo không nói về đơn. */
export function leaveHref(link: string | undefined, role: string): string | null {
  const id = leaveIdIn(link);
  const section = id && SCREEN[role as NavRole];
  return section ? `${pathOf(role as NavRole, section)}?${PARAM}=${id}` : null;
}

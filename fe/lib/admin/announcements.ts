/** Thông báo trung tâm gửi cho giáo viên, học sinh, phụ huynh (NTF-20). */
import { useCallback, useEffect, useRef, useState } from "react";
import api from "@/lib/api";
import { errorText } from "@/lib/approvals/requests";
import { logWarn } from "@/lib/log";
import { useGet } from "@/lib/paging/use-get";

export type AudienceRole = "teacher" | "student" | "parent";
export type Scope = "all" | "branch" | "class";

interface Named {
  id: string;
  name: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  roles: AudienceRole[];
  scope: Scope;
  branch: Named | null;
  class: Named | null;
  sentAt: string;
  sentBy: Named | null;
  recipientCount: number;
  readCount: number;
  recalledAt: string | null;
}

interface AnnouncementPage {
  items: Announcement[];
  /** null = hết. */
  nextCursor: string | null;
}

export interface Target {
  roles: AudienceRole[];
  scope: Scope;
  branchId: string;
  classId: string;
}

export const TITLE_MAX = 100;
export const BODY_MAX = 1000;
const PAGE_SIZE = 20;
/** Gửi cho cả trung tâm có thể lâu hơn mức chờ chung 10 giây. */
const SEND_TIMEOUT_MS = 60_000;

export const ROLES: { value: AudienceRole; label: string }[] = [
  { value: "teacher", label: "Giáo viên" },
  { value: "student", label: "Học sinh" },
  { value: "parent", label: "Phụ huynh" },
];

export const SCOPES: { value: Scope; label: string }[] = [
  { value: "all", label: "Toàn trung tâm" },
  { value: "branch", label: "Một cơ sở" },
  { value: "class", label: "Một lớp" },
];

/** Chỗ trong ngoặc vuông phải điền trước khi gửi. */
export const TEMPLATES = [
  {
    value: "holiday",
    label: "Nghỉ lễ",
    title: "Nghỉ học ngày [ngày nghỉ]",
    body: "Trung tâm nghỉ ngày [ngày nghỉ]. Các lớp học lại từ ngày [ngày học lại].\nLịch học bù sẽ được báo riêng cho từng lớp.",
  },
  {
    value: "maintenance",
    label: "Báo trước bảo trì",
    title: "Hệ thống bảo trì tối [ngày]",
    body: "Web và app tạm dừng từ [giờ bắt đầu] đến [giờ xong] ngày [ngày]. Lịch học tại lớp không thay đổi.",
  },
  { value: "blank", label: "Tự soạn", title: "", body: "" },
] as const;

export type TemplateId = (typeof TEMPLATES)[number]["value"];

/** Chỗ còn để trong ngoặc vuông của mẫu, vd. "[ngày nghỉ]". Ngoặc vuông người dùng tự gõ thì không tính. */
const BLANKS = new Set(TEMPLATES.flatMap(({ title, body }) => `${title} ${body}`.match(/\[[^\]]+\]/g) ?? []));
export const blankIn = (text: string) => [...BLANKS].find((blank) => text.includes(blank));

/** "Phụ huynh · Cơ sở 1"; đủ cả ba nhóm thì ghi "Tất cả". */
export function recipientsText({ roles, scope, branch, class: klass }: Announcement): string {
  const who =
    roles.length === ROLES.length
      ? "Tất cả"
      : ROLES.filter(({ value }) => roles.includes(value))
          .map(({ label }) => label)
          .join(", ");
  const where =
    scope === "all" ? "Toàn trung tâm" : ((scope === "branch" ? branch : klass)?.name ?? "Không còn trong hệ thống");
  return `${who} · ${where}`;
}

const isReady = ({ roles, scope, branchId, classId }: Target) =>
  roles.length > 0 && (scope === "all" || !!(scope === "branch" ? branchId : classId));

const scopeFields = ({ scope, branchId, classId }: Target) => ({
  scope,
  ...(scope === "branch" && { branchId }),
  ...(scope === "class" && { classId }),
});

/** Đường dẫn đếm người nhận; chưa chọn đủ thì null. */
export const audienceUrl = (target: Target) =>
  isReady(target)
    ? `/admin/announcements/audience?${new URLSearchParams({ roles: target.roles.join(","), ...scopeFields(target) })}`
    : null;

/**
 * Gửi lại đúng nội dung cũ (mạng chập chờn, bấm hai lần) thì dùng lại mã yêu cầu: máy chủ không gửi trùng.
 * Đổi nội dung hoặc người nhận là một thông báo khác, mã khác.
 */
export function useSend() {
  const last = useRef({ content: "", requestId: "" });
  return useCallback(async (title: string, body: string, target: Target) => {
    const message = { title, body, roles: target.roles, ...scopeFields(target) };
    const content = JSON.stringify(message);
    if (last.current.content !== content) last.current = { content, requestId: crypto.randomUUID() };
    const { data } = await api.post<{ id: string; recipientCount: number }>(
      "/admin/announcements",
      { requestId: last.current.requestId, ...message },
      { timeout: SEND_TIMEOUT_MS },
    );
    return data;
  }, []);
}

export const recallAnnouncement = (id: string) =>
  api.post<Partial<Announcement> | null>(`/admin/announcements/${id}/recall`);

const NO_MORE: { key: string; items: Announcement[]; nextCursor: string | null } = {
  key: "",
  items: [],
  nextCursor: null,
};

/** Danh sách đã gửi, mới nhất trước. Trang sau nối vào cuối. */
export function useAnnouncements(q: string, version: number) {
  const first = useGet<AnnouncementPage>("/admin/announcements", { q: q || undefined, limit: PAGE_SIZE }, version);
  const key = `${version}|${q}`;
  const [more, setMore] = useState(NO_MORE);
  const [moreError, setMoreError] = useState({ key: "", text: "" });
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [recalled, setRecalled] = useState<Record<string, string>>({});

  const current = useRef(key);
  useEffect(() => {
    current.current = key;
  }, [key]);

  const older = more.key === key ? more : null;
  const cursor = older ? older.nextCursor : (first.data?.nextCursor ?? null);
  const items = first.data && [
    ...first.data.items,
    ...(older?.items.filter((item) => !first.data!.items.some(({ id }) => id === item.id)) ?? []),
  ];

  const loadMore = async () => {
    if (!cursor || isLoadingMore) return;
    setIsLoadingMore(true);
    setMoreError({ key: "", text: "" });
    try {
      const { data } = await api.get<AnnouncementPage>("/admin/announcements", {
        params: { q: q || undefined, limit: PAGE_SIZE, cursor },
      });
      if (current.current === key) {
        setMore({ key, items: [...(older?.items ?? []), ...data.items], nextCursor: data.nextCursor });
      }
    } catch (error) {
      logWarn("Không tải thêm được thông báo đã gửi:", error);
      if (current.current === key) {
        setMoreError({ key, text: errorText(error, "Chưa tải thêm được. Vui lòng thử lại.") });
      }
    } finally {
      setIsLoadingMore(false);
    }
  };

  return {
    items: items?.map((item) => ({ ...item, recalledAt: item.recalledAt ?? recalled[item.id] ?? null })) ?? null,
    loading: first.loading,
    error: first.error,
    retry: first.retry,
    hasMore: !!cursor,
    isLoadingMore,
    moreError: moreError.key === key ? moreError.text : "",
    loadMore,
    /** Đổi dòng vừa thu hồi tại chỗ, giữ các trang đã tải. */
    markRecalled: (id: string, at: string) => setRecalled((old) => ({ ...old, [id]: at })),
  };
}

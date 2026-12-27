import api from "@/lib/api";
import { resetErrorMessage, resetPassword } from "@/lib/accounts/temp-password";
import { errorCode, friendlyError } from "@/lib/errors";
import { DASH, formatDateVN, formatTimeVN } from "@/lib/format/date";

/**
 * "Yêu cầu cần xử lý" (admin, approved draft UXM-10): contact messages,
 * forgotten passwords and registrations waiting for an admin.
 *
 * - GET /admin/approvals?type=&status=&q=&page=&limit= → { items, total, pendingCounts }
 * - GET /admin/approvals/pending-count → pendingCounts
 * - PATCH /admin/approvals/:id/resolve { note? }  (contact, password_reset)
 * - POST /admin/approve-user, POST /admin/reject-user (register)
 * - Someone else was first: 409 { code: "REQUEST_ALREADY_PROCESSED" }.
 */

export type RequestType = "contact" | "password_reset" | "register";
export type RequestStatus = "pending" | "resolved" | "approved" | "rejected";
export type Counts = Record<RequestType | "total", number>;

export interface RequestItem {
  _id: string;
  type: RequestType;
  status: RequestStatus;
  createdAt: string;
  userId: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: string | null;
  contactType: string | null;
  message: string | null;
  note: string | null;
}

export interface RequestFilter {
  closed: boolean;
  type: RequestType | null;
  q: string;
}

export const TYPES: RequestType[] = ["contact", "password_reset", "register"];
export const TYPE_LABEL: Record<RequestType, string> = {
  contact: "Liên hệ",
  password_reset: "Quên mật khẩu",
  register: "Đăng ký",
};
const CONTACT_LABEL: Record<string, string> = {
  register: "Đăng ký học",
  support: "Hỗ trợ",
  other: "Khác",
};
const ROLE_LABEL: Record<string, string> = {
  student: "Học sinh",
  parent: "Phụ huynh",
  teacher: "Giáo viên",
  admin: "Quản trị viên",
};

export const PAGE_SIZE = 20;
export const TEXT_MAX = 500;
export const REASON_MIN = 5;
export const MSG_REASON = `Nhập lý do từ ${REASON_MIN} đến ${TEXT_MAX} ký tự.`;
export const MSG_TAKEN = "Yêu cầu này vừa được người khác xử lý.";
export const MSG_RELOADED = "Danh sách đã được tải lại.";
export const MSG_LOAD = "Chưa tải được danh sách yêu cầu.";
export const MSG_ACTION = "Chưa xử lý được yêu cầu. Vui lòng thử lại.";
export const MSG_RESET_UNKNOWN =
  "Chưa nhận được trả lời của máy chủ, mật khẩu có thể đã đổi. Khi có mạng, hãy cấp lại ở mục Tài khoản.";

/** Note the server writes when a new temporary password closes the request. */
const RESET_NOTE = "Đã đặt lại mật khẩu";

// ---------- Text ----------

const count = (v: unknown) => (typeof v === "number" && v > 0 ? v : 0);

export function readCounts(data: any): Counts {
  const c = {
    contact: count(data?.contact),
    password_reset: count(data?.password_reset),
    register: count(data?.register),
  };
  return { ...c, total: c.contact + c.password_reset + c.register };
}

/** "2 liên hệ, 1 quên mật khẩu, 1 đăng ký": only the types that have some. */
export const countsText = (c: Counts) =>
  TYPES.filter((t) => c[t] > 0)
    .map((t) => `${c[t]} ${TYPE_LABEL[t].toLowerCase()}`)
    .join(", ");

export const isClosed = (r: RequestItem) => r.status !== "pending";

/** The account behind the request was deleted (an archived one still has its role). */
export const accountGone = (r: RequestItem) => !!r.userId && !r.role;

export const nameOf = (r: RequestItem) => r.name || r.email || "Không rõ tên";
export const roleOf = (r: RequestItem) => (r.role ? (ROLE_LABEL[r.role] ?? r.role) : null);

export function typeText(r: RequestItem): string {
  const kind = r.contactType ? CONTACT_LABEL[r.contactType] : undefined;
  return kind ? `${TYPE_LABEL[r.type]} · ${kind}` : TYPE_LABEL[r.type];
}

/** Second line of a card. */
export function summaryOf(r: RequestItem): string {
  if (r.type === "password_reset") return "Xin cấp lại mật khẩu";
  if (r.type === "register") return `Đăng ký tài khoản ${roleOf(r)?.toLowerCase() ?? ""}`.trim();
  return r.message ?? "";
}

export function closedText(r: RequestItem): string {
  if (r.status === "approved") return "Đã duyệt";
  if (r.status === "rejected") return "Đã từ chối";
  return r.type === "password_reset" && r.note === RESET_NOTE ? "Đã cấp lại" : "Đã xử lý";
}

/** Note of a closed request; the server's own one says the same as the label. */
export const noteOf = (r: RequestItem) => (r.note && r.note !== RESET_NOTE ? r.note : null);

/** "10:12 hôm nay", "16:25 hôm qua", "23/12/2026" (Vietnam time). */
export function timeText(value: string, now: Date = new Date()): string {
  const day = formatDateVN(value);
  if (day === DASH) return DASH;
  if (day === formatDateVN(now)) return `${formatTimeVN(value)} hôm nay`;
  const yesterday = formatDateVN(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  return day === yesterday ? `${formatTimeVN(value)} hôm qua` : day;
}

export const reasonError = (text: string): string | null => {
  const n = text.trim().length;
  return n >= REASON_MIN && n <= TEXT_MAX ? null : MSG_REASON;
};

export type RequestAction = "resolve" | "reset" | "reject" | "approve";

/** Buttons of a waiting request. A deleted account can only be closed or refused. */
export function actionsOf(r: RequestItem): RequestAction[] {
  if (isClosed(r)) return [];
  const gone = accountGone(r);
  if (r.type === "contact") return ["resolve"];
  if (r.type === "password_reset") return [gone ? "resolve" : "reset"];
  return gone ? ["reject"] : ["reject", "approve"];
}

// ---------- List ----------

/** Typed phone numbers are searched without spaces or dots, as they are stored. */
export function searchText(q: string): string {
  const text = q.trim().slice(0, 100);
  return /^[\d\s.+-]+$/.test(text) ? text.replace(/[\s.-]/g, "") : text;
}

/**
 * Query for "Đang chờ" / "Đã đóng". The API has no "closed" status yet: ask for
 * all and leave out the waiting ones. Once it has, change this line only:
 * { status: closed ? "closed" : "pending", limit: PAGE_SIZE }.
 */
const statusQuery = (closed: boolean) =>
  closed ? { status: "all", limit: 50 } : { status: "pending", limit: PAGE_SIZE };

export interface Batch {
  items: RequestItem[];
  /** Last page read; the next batch starts after it. */
  page: number;
  hasMore: boolean;
  counts: Counts;
}

/**
 * The next requests after `page`, without those already on screen (new requests
 * move the pages). Keeps reading while a page brings next to nothing, so
 * "Đã đóng" is never shown as empty just because the newest ones are waiting.
 */
export async function fetchBatch(filter: RequestFilter, page = 0, known: RequestItem[] = []): Promise<Batch> {
  const { status, limit } = statusQuery(filter.closed);
  const q = searchText(filter.q);
  const seen = new Set(known.map((r) => r._id));
  const items: RequestItem[] = [];
  for (;;) {
    page += 1;
    const { data } = await api.get("/admin/approvals", {
      params: { status, limit, page, ...(filter.type ? { type: filter.type } : {}), ...(q ? { q } : {}) },
    });
    const rows: RequestItem[] = Array.isArray(data?.items) ? data.items : [];
    for (const r of rows) {
      if (isClosed(r) !== filter.closed || seen.has(r._id)) continue;
      seen.add(r._id);
      items.push(r);
    }
    const hasMore = rows.length > 0 && page * limit < count(data?.total);
    if (!hasMore || items.length >= PAGE_SIZE / 2) {
      return { items, page, hasMore, counts: readCounts(data?.pendingCounts) };
    }
  }
}

export async function fetchCounts(): Promise<Counts> {
  return readCounts((await api.get("/admin/approvals/pending-count")).data);
}

// ---------- Actions: each returns the request as it is now ----------

export async function resolveRequest(r: RequestItem, note: string): Promise<RequestItem> {
  const text = note.trim();
  const { data } = await api.patch(`/admin/approvals/${r._id}/resolve`, text ? { note: text } : {});
  return { ...r, status: "resolved", note: data?.note ?? (text || null) };
}

export async function approveRegister(r: RequestItem): Promise<RequestItem> {
  await api.post("/admin/approve-user", { userId: r.userId });
  return { ...r, status: "approved" };
}

export async function rejectRegister(r: RequestItem, reason: string): Promise<RequestItem> {
  await api.post("/admin/reject-user", { userId: r.userId, reason: reason.trim() });
  return { ...r, status: "rejected", note: reason.trim() };
}

const TAKEN = new Error(MSG_TAKEN);

/**
 * New temporary password for the person who asked. The reset itself never says
 * "already done", and a second one would break the password another admin has
 * just read out: check first that the request is still waiting.
 */
export async function issuePassword(r: RequestItem): Promise<{ request: RequestItem; password: string | null }> {
  const { data } = await api.get("/admin/approvals", {
    params: { type: r.type, status: "pending", limit: 100, ...(r.email ? { q: r.email } : {}) },
  });
  if (!data?.items?.some((x: RequestItem) => x._id === r._id)) throw TAKEN;
  try {
    const password = await resetPassword(r.userId as string);
    return { request: { ...r, status: "resolved", note: RESET_NOTE }, password };
  } catch (error: any) {
    // Sent, but no answer: the old password may be gone already.
    throw error?.response ? error : new Error(MSG_RESET_UNKNOWN);
  }
}

/** Another admin was first. */
export const isTaken = (error: unknown) =>
  error === TAKEN || errorCode(error) === "REQUEST_ALREADY_PROCESSED";

/** The server will not do it, now or later (account deleted, archived…). */
export const isRefused = (error: any) => [400, 404, 409, 422].includes(error?.response?.status);

export const actionError = (error: unknown, action: RequestAction): string =>
  action === "reset" ? resetErrorMessage(error) : friendlyError(error, MSG_ACTION);

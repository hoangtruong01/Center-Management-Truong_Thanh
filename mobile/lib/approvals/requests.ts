import api from "@/lib/api";
import { resetErrorMessage, resetPassword } from "@/lib/accounts/temp-password";
import { errorCode, friendlyError } from "@/lib/errors";
import type { LeaveRequest } from "@/lib/leave/api";
import { shortText } from "@/lib/leave/text";

/**
 * "Yêu cầu cần xử lý" (admin, approved draft UXM-10): contact messages,
 * forgotten passwords and registrations waiting for an admin.
 *
 * - GET /admin/approvals?type=&status=&q=&page=&limit= → { items, total, pendingCounts }
 * - GET /admin/approvals/pending-count → pendingCounts
 * - PATCH /admin/approvals/:id/resolve { note? }  (contact, password_reset)
 * - POST /admin/approve-user, POST /admin/reject-user (register)
 * - Leave requests (ATT-01): listed here only when `type` names them, answered
 *   on their own screen (/leave/<id>). A server without them sends no
 *   `leave_request` count: nothing about them is shown then.
 * - Someone else was first: 409 { code: "REQUEST_ALREADY_PROCESSED" }.
 */

export type RequestType = "contact" | "password_reset" | "register" | "leave_request";
export type RequestStatus = "pending" | "resolved" | "approved" | "rejected" | "cancelled";
/** `leave_request` is missing on a server without leave requests. */
export type Counts = Record<Exclude<RequestType, "leave_request"> | "total", number> & { leave_request?: number };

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
  leave?: LeaveRequest | null;
}

export interface RequestFilter {
  closed: boolean;
  type: RequestType | null;
  q: string;
}

export const TYPES: RequestType[] = ["contact", "password_reset", "register", "leave_request"];
/** The types this server has. */
export const typesOf = (c: Counts | null) => TYPES.filter((t) => t !== "leave_request" || c?.leave_request !== undefined);
export const TYPE_LABEL: Record<RequestType, string> = {
  contact: "Liên hệ",
  password_reset: "Quên mật khẩu",
  register: "Đăng ký",
  leave_request: "Đơn xin nghỉ",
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
  // The server's own total leaves these out
  const leaves = data && "leave_request" in data ? { leave_request: count(data.leave_request) } : {};
  return { ...c, ...leaves, total: c.contact + c.password_reset + c.register + (leaves.leave_request ?? 0) };
}

/** "2 liên hệ, 1 quên mật khẩu, 1 đăng ký": only the types that have some. */
export const countsText = (c: Counts) =>
  TYPES.filter((t) => (c[t] ?? 0) > 0)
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
  if (r.leave) return shortText(r.leave);
  if (r.type === "password_reset") return "Xin cấp lại mật khẩu";
  if (r.type === "register") return `Đăng ký tài khoản ${roleOf(r)?.toLowerCase() ?? ""}`.trim();
  return r.message ?? "";
}

export function closedText(r: RequestItem): string {
  if (r.status === "approved") return "Đã duyệt";
  if (r.status === "rejected") return "Đã từ chối";
  if (r.status === "cancelled") return "Đã huỷ";
  return r.type === "password_reset" && r.note === RESET_NOTE ? "Đã cấp lại" : "Đã xử lý";
}

/** Note of a closed request; the server's own one says the same as the label. */
export const noteOf = (r: RequestItem) => (r.note && r.note !== RESET_NOTE ? r.note : null);

export const reasonError = (text: string): string | null => {
  const n = text.trim().length;
  return n >= REASON_MIN && n <= TEXT_MAX ? null : MSG_REASON;
};

export type RequestAction = "resolve" | "reset" | "reject" | "approve";

/** Buttons of a waiting request. A deleted account can only be closed or refused. */
export function actionsOf(r: RequestItem): RequestAction[] {
  if (isClosed(r) || r.type === "leave_request") return [];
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

export interface Batch {
  items: RequestItem[];
  /** Last page read; the next batch starts after it. */
  page: number;
  hasMore: boolean;
  counts: Counts;
}

/**
 * The next requests after `page`, without those already on screen (new requests
 * move the pages). Keeps reading while a page brings next to nothing.
 * `leaves`: this server is known to have leave requests; learned from the
 * first answer otherwise.
 */
export async function fetchBatch(filter: RequestFilter, page = 0, known: RequestItem[] = [], leaves = false): Promise<Batch> {
  const status = filter.closed ? "closed" : "pending";
  const limit = PAGE_SIZE;
  const type = filter.type ?? (leaves ? TYPES.join() : undefined);
  const q = searchText(filter.q);
  const seen = new Set(known.map((r) => r._id));
  const items: RequestItem[] = [];
  for (;;) {
    page += 1;
    const { data } = await api.get("/admin/approvals", {
      params: { status, limit, page, ...(type ? { type } : {}), ...(q ? { q } : {}) },
    });
    const counts = readCounts(data?.pendingCounts);
    if (!type && counts.leave_request !== undefined) return fetchBatch(filter, page - 1, known, true);
    const rows: RequestItem[] = Array.isArray(data?.items) ? data.items : [];
    for (const r of rows) {
      if (isClosed(r) !== filter.closed || seen.has(r._id)) continue;
      seen.add(r._id);
      items.push(r);
    }
    const hasMore = rows.length > 0 && page * limit < count(data?.total);
    if (!hasMore || items.length >= PAGE_SIZE / 2) {
      return { items, page, hasMore, counts };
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
 * New temporary password for the person who asked. The reset itself does not say
 * that this request is already closed: check first that it is still waiting.
 * `force`: the admin has read that someone else just gave one, and still wants it.
 */
export async function issuePassword(
  r: RequestItem,
  force = false,
): Promise<{ request: RequestItem; password: string | null }> {
  if (!force) {
    const { data } = await api.get("/admin/approvals", {
      params: { type: r.type, status: "pending", limit: 100, ...(r.email ? { q: r.email } : {}) },
    });
    if (!data?.items?.some((x: RequestItem) => x._id === r._id)) throw TAKEN;
  }
  try {
    const password = await resetPassword(r.userId as string, force);
    return { request: { ...r, status: "resolved", note: RESET_NOTE }, password };
  } catch (error: any) {
    // Sent, but no answer: the old password may be gone already.
    throw error?.response ? error : new Error(MSG_RESET_UNKNOWN);
  }
}

/** Another admin was first. */
export const isTaken = (error: unknown) =>
  error === TAKEN || ["REQUEST_ALREADY_PROCESSED", "LEAVE_ALREADY_PROCESSED"].includes(errorCode(error) ?? "");

/** The server will not do it, now or later (account deleted, archived…). */
export const isRefused = (error: any) => [400, 404, 409, 422].includes(error?.response?.status);

export const actionError = (error: unknown, action: RequestAction): string =>
  action === "reset" ? resetErrorMessage(error) : friendlyError(error, MSG_ACTION);

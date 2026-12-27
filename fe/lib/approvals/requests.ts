/**
 * "Yêu cầu cần xử lý" (ACC-02, admin): liên hệ, quên mật khẩu, đăng ký chờ duyệt.
 * Câu chữ và quy tắc giống mobile/lib/approvals/requests.ts.
 *
 * - GET /admin/approvals?type=&status=&q=&page=&limit= → { items, total, pendingCounts }
 * - GET /admin/approvals/pending-count
 * - PATCH /admin/approvals/:id/resolve { note? } (liên hệ, quên mật khẩu)
 * - POST /admin/approve-user, POST /admin/reject-user (đăng ký)
 * - POST /users/:id/reset-password { force? }: tự đóng yêu cầu quên mật khẩu của người đó.
 * - Người khác xử lý trước: 409 REQUEST_ALREADY_PROCESSED.
 */
import api, { apiErrorCode } from "@/lib/api";
import { translateErrorMessage } from "@/lib/stores/auth-store";

export type RequestType = "contact" | "password_reset" | "register";
export type RequestStatus = "pending" | "resolved" | "approved" | "rejected";
export type StatusFilter = "pending" | "closed" | "all";
export type RequestCounts = Record<RequestType | "total", number>;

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
  /** Cơ sở của tài khoản; null khi chưa có cơ sở, cơ sở đã xoá, hoặc yêu cầu liên hệ. */
  branchName?: string | null;
  contactType: string | null;
  message: string | null;
  resolvedByName: string | null;
  note: string | null;
}

export interface RequestFilter {
  status: StatusFilter;
  type: RequestType | null;
  q: string;
}

interface QueuePage {
  items: RequestItem[];
  total: number;
  pendingCounts: RequestCounts;
}

export const REQUEST_TYPES: RequestType[] = ["contact", "password_reset", "register"];
export const TYPE_LABEL: Record<RequestType, string> = {
  contact: "Liên hệ",
  password_reset: "Quên mật khẩu",
  register: "Đăng ký chờ duyệt",
};
export const STATUS_LABEL: Record<StatusFilter, string> = {
  pending: "Đang chờ",
  closed: "Đã đóng",
  all: "Tất cả",
};
const CONTACT_LABEL: Record<string, string> = {
  register: "Đăng ký học",
  support: "Hỗ trợ",
  other: "Khác",
};
export const ROLE_LABEL: Record<string, string> = {
  student: "Học sinh",
  parent: "Phụ huynh",
  teacher: "Giáo viên",
  admin: "Quản trị viên",
};

const PAGE_SIZE = 20;
export const TEXT_MAX = 500;
export const REASON_MIN = 5;
export const MSG_REASON = `Nhập lý do từ ${REASON_MIN} đến ${TEXT_MAX} ký tự.`;
export const MSG_TAKEN = "Yêu cầu này vừa được người khác xử lý.";
export const MSG_RELOADED = "Danh sách đã được tải lại.";
export const MSG_LOAD = "Chưa tải được danh sách yêu cầu.";
const MSG_ACTION = "Chưa xử lý được yêu cầu. Vui lòng thử lại.";
const MSG_NO_ANSWER =
  "Chưa nhận được trả lời của máy chủ, mật khẩu có thể đã đổi. Hãy tải lại trang; nếu yêu cầu đã đóng, cấp lại ở mục Tài khoản.";

/** Ghi chú BE tự viết khi cấp mật khẩu tạm làm yêu cầu tự đóng. */
const RESET_NOTE = "Đã đặt lại mật khẩu";

// ---------- Chữ hiển thị ----------

export const isClosed = (r: RequestItem) => r.status !== "pending";
/** Tài khoản của yêu cầu đã bị xoá (tài khoản lưu trữ vẫn còn vai trò). */
export const accountGone = (r: RequestItem) => !!r.userId && !r.role;
export const nameOf = (r: RequestItem) => r.name || r.email || "Không rõ tên";
export const roleOf = (r: RequestItem) => (r.role ? (ROLE_LABEL[r.role] ?? r.role) : null);

export function typeText(r: RequestItem): string {
  if (r.type === "register" && isClosed(r)) return "Đăng ký";
  const topic = r.contactType ? CONTACT_LABEL[r.contactType] : undefined;
  return topic ? `${TYPE_LABEL[r.type]} · ${topic}` : TYPE_LABEL[r.type];
}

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

/** Ghi chú của yêu cầu đã đóng; câu BE tự viết thì đã có ở nhãn "Đã cấp lại". */
export const noteOf = (r: RequestItem) => (r.note && r.note !== RESET_NOTE ? r.note : null);

const VN = "Asia/Ho_Chi_Minh";
const vnDay = (d: Date) => d.toLocaleDateString("vi-VN", { timeZone: VN });

/** "10:12 hôm nay", "16:25 hôm qua", "23/12/2026" (giờ Việt Nam). */
export function timeText(value: string, now: Date = new Date()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString("vi-VN", {
    timeZone: VN,
    hour: "2-digit",
    minute: "2-digit",
  });
  const day = vnDay(date);
  if (day === vnDay(now)) return `${time} hôm nay`;
  if (day === vnDay(new Date(now.getTime() - 24 * 60 * 60 * 1000))) return `${time} hôm qua`;
  return day;
}

export function formatPhone(phone: string): string {
  const digits = phone.replace(/[\s.-]/g, "");
  return /^0\d{9}$/.test(digits)
    ? `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`
    : phone.trim();
}
export const telUrl = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

export const isReasonValid = (text: string) => {
  const length = text.trim().length;
  return length >= REASON_MIN && length <= TEXT_MAX;
};

// ---------- Danh sách ----------

/** Số điện thoại gõ có dấu cách hoặc dấu chấm vẫn tìm được, vì lưu liền số. */
function searchText(q: string): string {
  const text = q.trim().slice(0, 100);
  return /^[\d\s.+-]+$/.test(text) ? text.replace(/[\s.-]/g, "") : text;
}

export interface Batch {
  items: RequestItem[];
  /** Trang cuối đã đọc. */
  page: number;
  hasMore: boolean;
  counts: RequestCounts;
}

/**
 * Các yêu cầu sau `page`, bỏ những cái đã hiện: có yêu cầu mới hoặc vừa xử lý xong thì các
 * trang bị xê dịch. Trang nào không thêm được gì thì đọc tiếp trang sau.
 */
export async function fetchBatch(
  filter: RequestFilter,
  page = 0,
  known: readonly RequestItem[] = [],
): Promise<Batch> {
  const q = searchText(filter.q);
  const seen = new Set(known.map((r) => r._id));
  for (;;) {
    page += 1;
    const { data } = await api.get<QueuePage>("/admin/approvals", {
      params: {
        status: filter.status,
        limit: PAGE_SIZE,
        page,
        type: filter.type ?? undefined,
        q: q || undefined,
      },
    });
    const items = data.items.filter((r) => !seen.has(r._id));
    const hasMore = data.items.length > 0 && page * PAGE_SIZE < data.total;
    if (items.length > 0 || !hasMore) {
      return { items, page, hasMore, counts: data.pendingCounts };
    }
  }
}

export async function fetchCounts(): Promise<RequestCounts> {
  return (await api.get<RequestCounts>("/admin/approvals/pending-count")).data;
}

/** Bản mới nhất của một yêu cầu (API không có đường đọc theo id). */
export async function findRequest(r: RequestItem): Promise<RequestItem | null> {
  const { data } = await api.get<QueuePage>("/admin/approvals", {
    params: {
      type: r.type,
      status: "all",
      limit: 100,
      q: r.email ?? r.phone ?? undefined,
    },
  });
  return data.items.find((x) => x._id === r._id) ?? null;
}

// ---------- Xử lý: trả về yêu cầu sau khi xử lý ----------

export async function resolveRequest(r: RequestItem, note: string): Promise<RequestItem> {
  const text = note.trim();
  const { data } = await api.patch<RequestItem>(
    `/admin/approvals/${r._id}/resolve`,
    text ? { note: text } : {},
  );
  return data;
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
 * Cấp mật khẩu tạm cho người gửi yêu cầu. Kiểm yêu cầu còn chờ trước khi gọi: cấp lần hai sẽ
 * làm hỏng mật khẩu mà quản trị viên khác vừa đọc cho người dùng.
 */
export async function issuePassword(
  r: RequestItem,
  force: boolean,
): Promise<{ request: RequestItem; password: string }> {
  const latest = await findRequest(r);
  if (!latest || isClosed(latest)) throw TAKEN;
  try {
    const { data } = await api.post<{ tempPassword: string }>(
      `/users/${r.userId}/reset-password`,
      force ? { force: true } : {},
    );
    return {
      request: { ...r, status: "resolved", note: RESET_NOTE },
      password: data.tempPassword,
    };
  } catch (error) {
    // Đã gửi mà không có trả lời: mật khẩu cũ có thể đã mất hiệu lực.
    throw (error as { response?: unknown })?.response ? error : new Error(MSG_NO_ANSWER);
  }
}

/** Quản trị viên khác vừa cấp mật khẩu tạm cho tài khoản này: hỏi lại rồi mới cấp đè. */
export const isJustReset = (error: unknown) => apiErrorCode(error) === "PASSWORD_JUST_RESET";

export const isTaken = (error: unknown) =>
  error === TAKEN || apiErrorCode(error) === "REQUEST_ALREADY_PROCESSED";

/** Máy chủ từ chối hẳn (tài khoản đã xoá, đã lưu trữ...), thử lại cũng không được. */
export const isRefused = (error: unknown) =>
  [400, 404, 409, 422].includes(
    (error as { response?: { status?: number } })?.response?.status ?? 0,
  );

const VIETNAMESE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/** Câu báo lỗi: câu tiếng Việt của BE thì giữ nguyên, còn lại dùng câu dịch chung. */
export function errorText(error: unknown, fallback = MSG_ACTION): string {
  if (error instanceof Error && error.message === MSG_NO_ANSWER) return error.message;
  const raw = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  const first: unknown = Array.isArray(raw) ? raw[0] : raw;
  if (typeof first === "string" && VIETNAMESE.test(first)) return first;
  return translateErrorMessage(error, fallback);
}

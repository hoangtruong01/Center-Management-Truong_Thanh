/**
 * Ô lịch cố định (class.schedule, lặp hằng tuần) không phải là Session. Khi buổi thường
 * của lớp đó, đúng ngày và giờ bắt đầu, bị huỷ ("Nghỉ buổi này", admin huỷ buổi đã duyệt,
 * "huỷ + học bù") thì ô cố định phải hiện "Nghỉ · <lý do>" thay vì như buổi bình thường.
 *
 * Khớp theo: lớp + ngày (giờ máy, web dùng ở VN) + giờ bắt đầu HH:mm.
 * Không so giờ kết thúc và phòng (đổi phòng hay rút ngắn vẫn là cùng buổi).
 * Cùng quy tắc với mobile/lib/schedule/cancelled-slots.ts.
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** "8:0" / "08:00" / "08:00:00" → "08:00"; "" nếu không phải giờ. */
export function normalizeHHMM(t: string | undefined | null): string {
  const m = /^\s*(\d{1,2}):(\d{1,2})/.exec(t ?? "");
  if (!m) return "";
  return `${pad(Number(m[1]))}:${pad(Number(m[2]))}`;
}

/** "YYYY-MM-DD" theo giờ máy. */
export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function slotKey(classId: string, date: Date, startTime: string): string {
  return `${classId}|${localDateKey(date)}|${normalizeHHMM(startTime)}`;
}

type IdRef = string | { _id?: string } | null | undefined;
const refId = (v: IdRef): string =>
  typeof v === "string" ? v : v?._id ? String(v._id) : "";

export interface CancelledSessionLike {
  _id: string;
  classId?: IdRef;
  startTime: string;
  status?: string | null;
  type?: string | null;
  cancelReason?: string | null;
}

export interface CancelledSlot {
  sessionId: string;
  /** "" khi huỷ không ghi lý do. */
  reason: string;
}

/**
 * slotKey → buổi thường đã huỷ của ô đó. Chỉ lấy buổi "regular": buổi bù / kiểm tra
 * không thay ô cố định nào. Ô có cả buổi huỷ và buổi đang hoạt động (đã khôi phục,
 * hoặc tạo lại) thì KHÔNG coi là nghỉ.
 */
export function cancelledSlotIndex(
  sessions: readonly CancelledSessionLike[] | undefined | null,
): Map<string, CancelledSlot> {
  const cancelled = new Map<string, CancelledSlot>();
  const active = new Set<string>();
  for (const s of sessions ?? []) {
    if ((s.type ?? "regular") !== "regular") continue;
    const classId = refId(s.classId);
    const start = new Date(s.startTime);
    if (!classId || Number.isNaN(start.getTime())) continue;
    const key = slotKey(classId, start, `${start.getHours()}:${start.getMinutes()}`);
    if (s.status === "cancelled") {
      cancelled.set(key, { sessionId: s._id, reason: (s.cancelReason ?? "").trim() });
    } else {
      active.add(key);
    }
  }
  for (const key of active) cancelled.delete(key);
  return cancelled;
}

/** Buổi huỷ của ô (lớp, ngày, giờ bắt đầu), hoặc undefined nếu ô không nghỉ. */
export function findCancelledSlot(
  index: Map<string, CancelledSlot>,
  classId: string,
  date: Date,
  startTime: string,
): CancelledSlot | undefined {
  return index.get(slotKey(classId, date, startTime));
}

/** Id các buổi huỷ đã được ô cố định hiển thị thay (không vẽ thêm thẻ riêng). */
export function coveredSessionIds(
  index: Map<string, CancelledSlot>,
  fixedSlotKeys: Iterable<string>,
): Set<string> {
  const ids = new Set<string>();
  for (const key of fixedSlotKeys) {
    const hit = index.get(key);
    if (hit) ids.add(hit.sessionId);
  }
  return ids;
}

/** "Nghỉ · Nghỉ lễ" hoặc "Nghỉ". */
export function cancelledSlotLabel(reason?: string | null): string {
  const r = (reason ?? "").trim();
  return r ? `Nghỉ · ${r}` : "Nghỉ";
}

/** Lý do nghỉ buổi: 1–200 ký tự sau trim (khớp SkipOccurrenceDto ở BE). */
export const SKIP_REASON_MAX = 200;

export function isValidSkipReason(reason: string | undefined | null): boolean {
  const r = (reason ?? "").trim();
  return r.length >= 1 && r.length <= SKIP_REASON_MAX;
}

/** Thời điểm bắt đầu của ô (ngày theo giờ máy + "HH:mm"), hoặc null nếu giờ sai. */
export function slotStartDate(date: Date, startTime: string): Date | null {
  const hhmm = normalizeHHMM(startTime);
  if (!hhmm || Number.isNaN(date.getTime())) return null;
  const [h, m] = hhmm.split(":").map(Number);
  const start = new Date(date);
  start.setHours(h, m, 0, 0);
  return start;
}

/** Ô đã tới hoặc qua giờ bắt đầu: không cho nghỉ / khôi phục nữa. Giờ sai coi như đã qua. */
export function hasSlotStarted(date: Date, startTime: string, now: Date = new Date()): boolean {
  const start = slotStartDate(date, startTime);
  return !start || start.getTime() <= now.getTime();
}

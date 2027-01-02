/** Buổi chờ duyệt: giờ học, yêu cầu dời giờ của giáo viên và câu báo sau khi admin xử lý. */
import { SessionStatus, type Session } from "@/lib/stores/schedule-store";

/** Giờ đã duyệt gần nhất và người xin dời. Buổi mới tạo và yêu cầu gửi từ bản cũ không có. */
export interface MoveRequest {
  startTime: string;
  endTime: string;
  requestedBy?: { _id: string; name: string } | null;
}

export type PendingSession = Session & { moveRequest?: MoveRequest | null };

const WEEKDAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** "Thứ Hai 28/12, 18:00–19:30" */
export function formatSlot(slot: { startTime: string; endTime: string }): string {
  const start = new Date(slot.startTime);
  const day = `${WEEKDAYS[start.getDay()]} ${pad(start.getDate())}/${pad(start.getMonth() + 1)}`;
  return `${day}, ${hhmm(start)}–${hhmm(new Date(slot.endTime))}`;
}

export const hasStarted = (slot: { startTime: string }): boolean =>
  new Date(slot.startTime).getTime() <= Date.now();

export interface ReviewNotice {
  kind: "success" | "warning";
  message: string;
}

/**
 * Câu báo theo buổi mà API trả về, không theo thao tác đã gửi: từ chối yêu cầu dời thì buổi có thể
 * về giờ đã duyệt hoặc chuyển thành nghỉ. `notified`: số người được báo lịch mới, nếu biết.
 */
export function reviewNotice(
  sent: SessionStatus.Approved | SessionStatus.Cancelled,
  before: PendingSession,
  after: Session,
  notified?: number,
): ReviewNotice {
  if (sent === SessionStatus.Approved) {
    return {
      kind: "success",
      message: before.moveRequest
        ? `Đã duyệt${notified ? ` và báo cho ${notified} người` : ""}. Buổi học dời sang ${formatSlot(after)}.`
        : "Đã duyệt buổi học",
    };
  }
  if (after.status === SessionStatus.Approved) {
    return {
      kind: "success",
      message: `Đã từ chối. Buổi học về giờ đã duyệt: ${formatSlot(after)}.`,
    };
  }
  if (!before.moveRequest) return { kind: "success", message: "Đã từ chối buổi học" };
  return {
    kind: "warning",
    message: [`Buổi ${formatSlot(after)} chuyển thành nghỉ.`, after.cancelReason]
      .filter(Boolean)
      .join(" "),
  };
}

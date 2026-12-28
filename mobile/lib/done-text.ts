/** Words of the "finished" screens. */
import { moneyText } from "@/lib/format/numbers";

const MINUTE = 60_000;

/** "2 ngày", "3 giờ", "12 phút": rounded down, one minute at least. */
export function lateText(due: Date, handedIn: Date): string {
  const minutes = Math.max(1, Math.floor((handedIn.getTime() - due.getTime()) / MINUTE));
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} giờ` : `${Math.floor(hours / 24)} ngày`;
}

export function handedInText(work: { title: string; dueDate: Date }, sent: { status: string; submittedAt: Date }) {
  const late = sent.status === "late";
  return {
    title: late ? `Đã nộp bài, muộn ${lateText(work.dueDate, sent.submittedAt)}` : "Đã nộp bài",
    text: `${work.title} đã được gửi cho giáo viên.`,
    quiet: late,
  };
}

/** What a fee is called while its payment is followed. */
export const feeName = ({ title, className }: { title?: string; className?: string }) =>
  [title, className && !title?.includes(className) ? `lớp ${className}` : ""].filter(Boolean).join(", ");

/** Only after the server says `success`. */
export function feeReceived(name?: string, amount?: number) {
  const money = amount ? moneyText(amount) : "";
  const what = name ? (money ? `${money} cho ${name}.` : `${name}.`) : money && `${money}.`;
  return { title: "Đã nhận học phí", text: [what, "Khoản này nằm trong mục Học phí."].filter(Boolean).join(" ") };
}

export const CASH_NOTED = "Đã ghi nhận. Trung tâm sẽ xác nhận khi nhận tiền";

/** Line above the attendance list. */
export function markedText(rows: { status: string | null }[]): string {
  const marked = rows.filter((r) => r.status).length;
  return marked === rows.length ? `Đã điểm danh đủ ${marked} em` : `Đã điểm danh ${marked} trên ${rows.length} em`;
}

const KINDS = [["present", "có mặt"], ["late", "muộn"], ["absent", "vắng"], ["excused", "có phép"]] as const;
/** "10 có mặt, 1 muộn"; empty when nobody is marked. */
export const markedKinds = (rows: { status: string | null }[]): string =>
  KINDS.map(([status, name]) => [rows.filter((r) => r.status === status).length, name] as const)
    .filter(([n]) => n > 0)
    .map(([n, name]) => `${n} ${name}`)
    .join(", ");

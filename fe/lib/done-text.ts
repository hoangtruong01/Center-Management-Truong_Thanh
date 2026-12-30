/** Câu chữ của các lúc hoàn thành, giống mobile/lib/done-text.ts. */
import { money } from "@/lib/overview/text";

const MINUTE = 60_000;

/** "2 ngày", "3 giờ", "12 phút": làm tròn xuống, ít nhất một phút. */
function lateText(due: string, handedIn: string): string {
  const minutes = Math.max(1, Math.floor((Date.parse(handedIn) - Date.parse(due)) / MINUTE));
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} giờ` : `${Math.floor(hours / 24)} ngày`;
}

/** Server quyết định bài có muộn hay không. */
export function handedInText(
  work: { title: string; dueDate: string },
  sent: { status: string; submittedAt: string },
) {
  const quiet = sent.status === "late";
  return {
    title: quiet ? `Đã nộp bài, muộn ${lateText(work.dueDate, sent.submittedAt)}` : "Đã nộp bài",
    text: `${work.title} đã được gửi cho giáo viên.`,
    quiet,
  };
}

const feeName = ({ title, className }: { title: string; className?: string }) =>
  className && !title.includes(className) ? `${title}, lớp ${className}` : title;

/** Chỉ dùng khi server báo `success`. */
export const feeReceivedText = (amount: number, fees: { title: string; className?: string }[]) =>
  `${money(amount)}${fees.length ? ` cho ${fees.map(feeName).join("; ")}` : ""}. Khoản này nằm trong mục Học phí.`;

export const CASH_NOTED = "Đã ghi nhận. Trung tâm sẽ xác nhận khi nhận tiền";

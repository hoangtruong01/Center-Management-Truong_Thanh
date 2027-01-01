/** The student's own fees (GET /payment-requests/my/all): what each row and each number says. */
import { DASH, formatDateVN, toDate } from "@/lib/format/date";
import { moneyText } from "@/lib/format/numbers";
import { feeDueLabel, type DueLabel } from "@/lib/home/today";
import { vnClock } from "@/lib/home/vn-clock";
import type { StudentPaymentRequest } from "@/lib/stores/payment-requests-store";
import { isOpenFee } from "./children-summary";
import { scholarshipLine } from "./scholarship";

type Fee = StudentPaymentRequest;

/** Nearest due date first; without a due date last. */
export function openFees(fees: Fee[]): Fee[] {
  const due = (f: Fee) => toDate(f.dueDate)?.getTime() ?? Infinity;
  return fees.filter(isOpenFee).sort((a, b) => (due(a) === due(b) ? 0 : due(a) - due(b)));
}

/** "Toán 9A · Học phí tháng 12/2026" */
export const feeTitle = (f: Fee): string => [f.className, f.title].filter(Boolean).join(" · ") || "Học phí";

/** "Hạn 25/12/2026 · đã trừ học bổng 50%: 600.000 ₫" */
export function feeDetail(f: Fee): string {
  const due = toDate(f.dueDate) ? `Hạn ${formatDateVN(f.dueDate)}` : "Không có hạn";
  const when = f.status === "paid" && toDate(f.paidAt) ? `Đã đóng ngày ${formatDateVN(f.paidAt)}` : due;
  const off = scholarshipLine(f);
  return off ? `${when} · đã trừ ${off.label.replace("Học", "học")}: ${moneyText(off.amount)}` : when;
}

/** How long is left, or what became of the fee; null when there is nothing to say. */
export function feeChip(f: Fee, now = new Date()): DueLabel | null {
  if (f.status === "paid") return { text: "Đã thanh toán", tone: "green" };
  if (f.status === "cancelled") return { text: "Đã huỷ", tone: "gray" };
  if (f.status === "waived") return { text: "Được miễn", tone: "violet" };
  const due = toDate(f.dueDate);
  return due && feeDueLabel(vnClock(due), vnClock(now));
}

export const paidTotal = (fees: Fee[]): number =>
  fees.reduce((sum, f) => sum + (f.status === "paid" ? Number(f.finalAmount) || 0 : 0), 0);

/** The scholarship as the fee due next shows it, else the newest one: "50%", an amount, or "Không có". */
export function scholarshipNow(fees: Fee[]): string {
  const made = (f: Fee) => toDate(f.createdAt)?.getTime() ?? 0;
  const fee = openFees(fees)[0] ?? fees.filter((f) => f.status !== "cancelled" && f.status !== "waived").sort((a, b) => made(b) - made(a))[0];
  if (!fee) return DASH;
  const off = scholarshipLine(fee);
  if (!off) return "Không có";
  return off.label.endsWith("%") ? off.label.replace("Học bổng ", "") : moneyText(off.amount);
}

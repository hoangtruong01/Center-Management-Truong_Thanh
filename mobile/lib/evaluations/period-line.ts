import { formatDateVN } from "@/lib/format/date";
import type { ActivePeriod, PendingEvaluation } from "@/lib/stores/feedback-store";

/**
 * "Kỳ: Giữa kỳ 1, hạn 10/01/2027" under a teacher. Only needed when several
 * periods are open: then the same teacher can be listed once per period, each
 * with its own last day. With one period the last day is above the list.
 */
export function periodLine(item: PendingEvaluation, open: ActivePeriod[]): string | null {
  if (open.length < 2) return null;
  const end = open.find((p) => p._id === item.periodId)?.endDate;
  return `Kỳ: ${item.periodName}${end ? `, hạn ${formatDateVN(end)}` : ""}`;
}

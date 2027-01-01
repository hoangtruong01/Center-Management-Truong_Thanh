"use client";

import ReceiptButton from "@/components/payment/receipt-button";
import ReceiptTag from "@/components/payment/receipt-tag";
import { LoadFailed, OverviewCard, OverviewLoading, OverviewNote, OverviewRow } from "@/components/overview/overview-ui";
import { formatDateTime } from "@/lib/date";
import { useGet } from "@/lib/paging/use-get";
import { vnd } from "@/lib/payments/charge";
import { paidFor } from "@/lib/payments/fees";
import { receiptMethod } from "@/lib/payments/receipt";
import type { StudentPaymentRequest } from "@/lib/stores/payment-requests-store";
import type { Payment } from "@/lib/stores/payments-store";

/** Đủ cho một học kỳ. Cũ hơn thì xem ở trang thanh toán. */
const SHOWN = 6;

const studentIdOf = ({ studentId }: Payment) => (typeof studentId === "string" ? studentId : studentId?._id);

interface PaidCardProps {
  /** Mọi khoản thu đã tải, để ghi giao dịch này trả cho khoản nào. */
  fees: StudentPaymentRequest[];
  /** Chỉ xem giao dịch của một con. */
  childId?: string | null;
  /** Gia đình nhiều con: ghi tên con ở từng dòng. */
  showStudent?: boolean;
}

/** Các lần đã đóng tiền thành công, có biên lai thì mở được biên lai. */
export default function PaidCard({ fees, childId, showStudent }: PaidCardProps) {
  const { data, error, retry } = useGet<Payment[]>("/payments/my", {});
  const paid = (data ?? [])
    .filter((p) => p.status === "success" && p.amount > 0 && p.method !== "SCHOLARSHIP")
    .filter((p) => !childId || studentIdOf(p) === childId);

  return (
    <OverviewCard
      title="Đã thanh toán"
      footer={paid.length > SHOWN && `${SHOWN} lần gần nhất. Xem đủ ở Lịch sử giao dịch của trang thanh toán.`}
    >
      {error ? (
        <LoadFailed onRetry={retry}>Chưa tải được các lần đã đóng.</LoadFailed>
      ) : !data ? (
        <OverviewLoading>Đang tải các lần đã đóng...</OverviewLoading>
      ) : paid.length === 0 ? (
        <OverviewNote>Chưa có lần đóng nào.</OverviewNote>
      ) : (
        <ul>
          {paid.slice(0, SHOWN).map((payment) => {
            const { title, student } = paidFor(payment.requestIds, fees);
            return (
              <OverviewRow
                key={payment._id}
                title={title || "Học phí"}
                detail={[
                  showStudent && student,
                  formatDateTime(payment.paidAt ?? payment.createdAt),
                  receiptMethod(payment.method),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                tag={payment.receiptNo && <ReceiptTag payment={payment} />}
              >
                <div className="ml-auto flex items-center gap-3">
                  <strong className="whitespace-nowrap tabular-nums text-gray-900">{vnd(payment.amount)}</strong>
                  <ReceiptButton payment={payment} />
                </div>
              </OverviewRow>
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}

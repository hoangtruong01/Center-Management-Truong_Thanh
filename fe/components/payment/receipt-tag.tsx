import { Tag } from "@/components/overview/overview-ui";
import { vnd } from "@/lib/payments/charge";
import type { ReceiptInfo } from "@/lib/payments/receipt";

/** Số biên lai của một giao dịch, kèm phần đã hoàn. */
export default function ReceiptTag({ payment }: { payment: { amount: number } & ReceiptInfo }) {
  const { receiptNo, refundedAmount, amount } = payment;
  if (!receiptNo) return null;
  if (!refundedAmount) return <Tag tone="gray">{receiptNo}</Tag>;
  return (
    <Tag tone="amber" className="text-amber-800">
      {receiptNo} · đã hoàn {refundedAmount >= amount ? "tiền" : vnd(refundedAmount)}
    </Tag>
  );
}

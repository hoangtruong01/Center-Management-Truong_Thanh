import { Tag } from "@/components/overview/overview-ui";
import type { TagTone } from "@/lib/overview/lessons";
import { vnClock } from "@/lib/overview/vn-clock";
import type { StudentPaymentRequest } from "@/lib/stores/payment-requests-store";

const CLOSED: Partial<
  Record<StudentPaymentRequest["status"], { label: string; tone: TagTone; note: string }>
> = {
  paid: { label: "Đã thanh toán", tone: "green", note: "Không cần đóng lại." },
  cancelled: { label: "Đã huỷ", tone: "gray", note: "Trung tâm đã huỷ khoản này, không cần đóng." },
  waived: { label: "Được miễn", tone: "violet", note: "Khoản này được miễn, không cần đóng." },
};

/** Khoản mở từ thông báo mà nay không còn phải đóng. Khoản còn phải đóng thì không hiện gì. */
export default function ClosedFeeNote({ fee }: { fee: StudentPaymentRequest | undefined }) {
  const closed = fee && CLOSED[fee.status];
  if (!closed) return null;
  const paidOn =
    fee.status === "paid" && fee.paidAt
      ? `Đóng ngày ${vnClock(fee.paidAt).toLocaleDateString("vi-VN")}. `
      : "";
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[20px] bg-white px-4 py-3"
    >
      <div className="min-w-0 flex-1 basis-48">
        <p className="wrap-break-word font-bold text-gray-900">
          {fee.className} · {fee.title}
        </p>
        <p className="text-[13px] text-gray-600">
          {paidOn}
          {closed.note}
        </p>
      </div>
      <Tag tone={closed.tone}>{closed.label}</Tag>
    </div>
  );
}

import {
  ActionLink,
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
  StatStrip,
  Tag,
} from "@/components/overview/overview-ui";
import PaidCard from "@/components/payment/paid-card";
import { SubjectTile } from "@/components/ui/icon";
import { Skeleton } from "@/components/ui/skeleton";
import { feeDueLabel } from "@/lib/overview/due";
import { money } from "@/lib/overview/text";
import { useNow } from "@/lib/overview/use-now";
import { vnClock } from "@/lib/overview/vn-clock";
import { feeDate, paymentUrl, totalOf, unpaidByDue } from "@/lib/payments/fees";
import {
  usePaymentRequestsStore,
  type StudentPaymentRequest,
} from "@/lib/stores/payment-requests-store";

/** Màn Học phí của học sinh: các khoản cần đóng và các lần đã đóng. */
export default function FeesSummary({ scholarship }: { scholarship: string }) {
  const now = useNow();
  const { myRequests, isLoading, error, fetchMyRequests } = usePaymentRequestsStore();
  const isFirstLoad = isLoading && myRequests.length === 0;
  const unpaid = unpaidByDue(myRequests);
  const paid = myRequests.filter((fee) => fee.status === "paid");
  const total = (fees: StudentPaymentRequest[]) =>
    isFirstLoad ? <Skeleton className="my-1 h-6 w-28" /> : error ? "—" : money(totalOf(fees));

  return (
    <div className="space-y-4">
      <StatStrip
        stats={[
          { label: "Chờ thanh toán", value: total(unpaid) },
          { label: "Đã thanh toán", value: total(paid) },
          { label: "Học bổng", value: scholarship },
        ]}
      />
      <OverviewCard
        title="Khoản cần đóng"
        footer={<FooterLink href="/payment">Trang thanh toán và lịch sử</FooterLink>}
      >
        {isFirstLoad ? (
          <OverviewLoading>Đang tải học phí...</OverviewLoading>
        ) : error ? (
          <LoadFailed onRetry={() => void fetchMyRequests()}>Chưa tải được học phí.</LoadFailed>
        ) : unpaid.length === 0 ? (
          <OverviewNote>Không có khoản cần thanh toán.</OverviewNote>
        ) : (
          <ul>
            {unpaid.map((fee) => (
              <FeeRow key={fee._id} fee={fee} now={now} />
            ))}
          </ul>
        )}
      </OverviewCard>
      <PaidCard fees={myRequests} />
    </div>
  );
}

function FeeRow({ fee, now }: { fee: StudentPaymentRequest; now: Date }) {
  const name = `${fee.className} · ${fee.title}`;
  const due = fee.dueDate ? feeDueLabel(vnClock(fee.dueDate), now) : null;
  return (
    <OverviewRow
      lead={<SubjectTile subject={fee.classSubject || fee.className} />}
      title={name}
      detail={[
        fee.dueDate ? `Hạn ${feeDate(fee.dueDate)}` : "Không có hạn",
        discountText(fee),
      ]
        .filter(Boolean)
        .join(" · ")}
      tag={due && <Tag tone={due.tone}>{due.text}</Tag>}
    >
      <div className="ml-auto flex items-center gap-3">
        <strong className="whitespace-nowrap tabular-nums text-gray-900">{money(fee.finalAmount)}</strong>
        <ActionLink main label="Thanh toán" target={name} href={paymentUrl(fee.studentId, fee._id)} />
      </div>
    </OverviewRow>
  );
}

/** "đã trừ học bổng 50%: 600.000đ"; học bổng giảm theo số tiền thì không có phần trăm. */
function discountText({ discountAmount, scholarshipPercent }: StudentPaymentRequest) {
  if (!(discountAmount > 0)) return "";
  const percent = scholarshipPercent > 0 ? ` ${scholarshipPercent}%` : "";
  return `đã trừ học bổng${percent}: ${money(discountAmount)}`;
}

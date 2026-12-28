import { FooterLink, LoadFailed, OverviewCard, OverviewLoading } from "@/components/overview/overview-ui";
import { money } from "@/lib/overview/text";
import { isUnpaid, totalOf } from "@/lib/payments/fees";
import {
  usePaymentRequestsStore,
  type StudentPaymentRequest,
} from "@/lib/stores/payment-requests-store";
import { cn } from "@/lib/utils";

export default function StudentFeesCard() {
  const { myRequests, isLoading, error, fetchMyRequests } = usePaymentRequestsStore();
  return (
    <OverviewCard title="Thông tin học phí" footer={<FooterLink href="/payment">Xem học phí</FooterLink>}>
      {error ? (
        <LoadFailed onRetry={() => void fetchMyRequests()}>Chưa tải được học phí.</LoadFailed>
      ) : isLoading && myRequests.length === 0 ? (
        <OverviewLoading>Đang tải học phí...</OverviewLoading>
      ) : (
        <dl className="grid gap-3 px-4 pb-4 pt-1.5 sm:grid-cols-2">
          <Total label="Cần thanh toán" fees={myRequests.filter(isUnpaid)} isDue />
          <Total label="Đã thanh toán" fees={myRequests.filter((fee) => fee.status === "paid")} />
        </dl>
      )}
    </OverviewCard>
  );
}

function Total({ label, fees, isDue }: { label: string; fees: StudentPaymentRequest[]; isDue?: boolean }) {
  const isRed = isDue && fees.length > 0;
  return (
    <div className={cn("rounded-xl px-3.5 py-3", isRed ? "bg-red-50" : isDue ? "bg-gray-50" : "bg-green-50")}>
      <dt className="text-[13px] text-gray-600">
        {label}, {fees.length} khoản
      </dt>
      <dd
        className={cn(
          "text-xl font-extrabold tabular-nums",
          isRed ? "text-red-600" : isDue ? "text-gray-900" : "text-green-600",
        )}
      >
        {money(totalOf(fees))}
      </dd>
    </div>
  );
}

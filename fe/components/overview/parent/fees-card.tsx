import {
  ActionLink,
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
  Tag,
} from "@/components/overview/overview-ui";
import { SubjectTile } from "@/components/ui/icon";
import { pathOf } from "@/lib/navigation";
import { feeRows, feeText } from "@/lib/overview/fee-rows";
import { money } from "@/lib/overview/text";
import { useNow } from "@/lib/overview/use-now";
import { isUnpaid, paymentUrl, totalOf } from "@/lib/payments/fees";
import { usePaymentRequestsStore } from "@/lib/stores/payment-requests-store";

export default function ChildFeesCard({ childId }: { childId: string }) {
  const now = useNow();
  const { childrenRequests, isLoading, error, fetchChildrenRequests } = usePaymentRequestsStore();
  const { unpaid, paid, rows, hidden } = feeRows(childrenRequests, childId);

  return (
    <OverviewCard
      title="Học phí"
      footer={
        <>
          {paid.length > 0 && (
            <span>
              Đã thanh toán {paid.length} khoản, {money(totalOf(paid))}
            </span>
          )}
          <FooterLink href={pathOf("parent", "payments")}>
            {hidden > 0 ? `Xem cả ${unpaid.length} khoản chưa đóng` : "Xem học phí"}
          </FooterLink>
        </>
      }
    >
      {error ? (
        <LoadFailed onRetry={() => void fetchChildrenRequests()}>Chưa tải được học phí.</LoadFailed>
      ) : isLoading && childrenRequests.length === 0 ? (
        <OverviewLoading>Đang tải học phí...</OverviewLoading>
      ) : rows.length === 0 ? (
        <OverviewNote>Chưa có khoản học phí nào.</OverviewNote>
      ) : (
        <ul>
          {rows.map((fee) => {
            const { detail, due } = feeText(fee, now);
            const title = fee.title || fee.className;
            return (
              <OverviewRow
                key={fee._id}
                lead={<SubjectTile subject={fee.classSubject || fee.className} />}
                title={title}
                detail={detail}
                tag={due && <Tag tone={due.tone}>{due.text}</Tag>}
              >
                {isUnpaid(fee) ? (
                  <ActionLink
                    label="Thanh toán"
                    target={`${title}, ${fee.className}`}
                    href={paymentUrl(childId, fee._id)}
                  />
                ) : (
                  <Tag tone="green">Đã thanh toán</Tag>
                )}
              </OverviewRow>
            );
          })}
        </ul>
      )}
    </OverviewCard>
  );
}

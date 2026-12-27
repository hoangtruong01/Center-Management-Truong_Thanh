"use client";

import {
  ActionLink,
  FooterLink,
  LoadFailed,
  OverviewCard,
  OverviewColumns,
  OverviewNote,
  OverviewRow,
  StatStrip,
} from "@/components/overview/overview-ui";
import UpcomingLessons from "@/components/overview/upcoming-lessons";
import { formatAttendanceRate } from "@/lib/attendance-rate";
import { pathOf } from "@/lib/navigation";
import { upcomingLessons } from "@/lib/overview/lessons";
import { joinText, money, scoreText } from "@/lib/overview/text";
import { isOverdue, paymentUrl, totalOf, unpaidFees } from "@/lib/payments/fees";
import type { ParentDashboardData } from "@/lib/stores/parent-dashboard-store";
import { usePaymentRequestsStore } from "@/lib/stores/payment-requests-store";

const MAX_FEES = 4;

/** Phần đầu Tổng quan của phụ huynh, theo con đang chọn (UXW-08). */
export default function ParentOverview({
  data,
  averageScore,
}: {
  data: ParentDashboardData;
  /** Thang 10; null khi chưa có điểm. */
  averageScore: number | null;
}) {
  const { childrenRequests, isLoading, error, fetchChildrenRequests } = usePaymentRequestsStore();
  const child = data.child;
  if (!child) return null;

  const unpaid = unpaidFees(childrenRequests, child._id);
  const paid = (childrenRequests.find((c) => c.studentId === child._id)?.requests ?? []).filter(
    (fee) => fee.status === "paid",
  );
  const feesReady = !error && (!isLoading || childrenRequests.length > 0);
  const lessons = upcomingLessons({
    classes: data.classes,
    sessions: data.scheduleSessions,
    records: data.attendanceRecords,
  });

  return (
    <div className="space-y-4">
      <StatStrip
        stats={[
          { label: "Con đang học", value: `${data.classes.length} lớp` },
          { label: "Chuyên cần", value: formatAttendanceRate(data.attendanceStats.rate) },
          { label: "Điểm trung bình", value: scoreText(averageScore) },
          { label: "Cần thanh toán", value: feesReady ? money(totalOf(unpaid)) : "—" },
        ]}
      />
      <OverviewColumns>
        <UpcomingLessons
          title={`Lịch của ${child.name}`}
          lessons={lessons}
          scheduleHref={pathOf("parent", "schedule")}
        />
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
                {unpaid.length > MAX_FEES ? `Xem cả ${unpaid.length} khoản` : "Xem học phí"}
              </FooterLink>
            </>
          }
        >
          {error ? (
            <LoadFailed onRetry={() => void fetchChildrenRequests()}>Chưa tải được học phí.</LoadFailed>
          ) : !feesReady ? (
            <OverviewNote loading>Đang tải học phí...</OverviewNote>
          ) : unpaid.length === 0 ? (
            <OverviewNote>Không có khoản cần thanh toán.</OverviewNote>
          ) : (
            <ul>
              {unpaid.slice(0, MAX_FEES).map((fee) => {
                const title = `${fee.className} · ${fee.title}`;
                return (
                  <OverviewRow
                    key={fee._id}
                    title={title}
                    detail={
                      <>
                        {joinText(
                          money(fee.finalAmount),
                          fee.dueDate &&
                            `hạn ${new Date(fee.dueDate).toLocaleDateString("vi-VN")}`,
                        )}
                        {isOverdue(fee) && <span className="whitespace-nowrap font-bold text-red-700"> · Quá hạn</span>}
                      </>
                    }
                  >
                    <ActionLink
                      label="Thanh toán"
                      target={title}
                      href={paymentUrl(child._id, fee._id)}
                    />
                  </OverviewRow>
                );
              })}
            </ul>
          )}
        </OverviewCard>
      </OverviewColumns>
    </div>
  );
}

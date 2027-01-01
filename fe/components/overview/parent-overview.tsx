"use client";

import { Banknote, BookOpen, CircleCheck, Star } from "lucide-react";
import { OverviewColumns } from "@/components/overview/overview-ui";
import ChildFeesCard from "@/components/overview/parent/fees-card";
import ChildGradesCard from "@/components/overview/parent/grades-card";
import ChildInfoCard from "@/components/overview/parent/child-info-card";
import StatGrid from "@/components/overview/stat-grid";
import { formatAttendanceRate } from "@/lib/attendance-rate";
import { decimal } from "@/lib/decimal";
import type { ChildGrades } from "@/lib/grades/use-child-grades";
import { pathOf } from "@/lib/navigation";
import { shortMoney } from "@/lib/overview/text";
import { childNames } from "@/lib/overview/today";
import { totalOf, unpaidFees } from "@/lib/payments/fees";
import type { ParentDashboardData } from "@/lib/stores/parent-dashboard-store";
import { usePaymentRequestsStore } from "@/lib/stores/payment-requests-store";

/** Tổng quan của phụ huynh theo con đang chọn (UXW-10). */
export default function ParentOverview({
  data,
  grades,
  onOpenDetail,
}: {
  data: ParentDashboardData;
  grades: ChildGrades;
  onOpenDetail: () => void;
}) {
  const { childrenRequests, isLoading, error } = usePaymentRequestsStore();
  const { child, children } = data;
  if (!child) return null;
  // Lớp đã kết thúc vẫn có tên con; cùng quy tắc với Lịch học.
  const classes = data.classes.filter(({ status }) => !status || status === "active");

  const feesReady = !error && (!isLoading || childrenRequests.length > 0);
  const average = grades.summary?.average10 ?? null;
  const name = childNames(children.map((c) => c.name))[children.indexOf(child)] || "con";
  const progress = pathOf("parent", "progress");

  return (
    <div className="space-y-4">
      <StatGrid
        items={[
          {
            icon: BookOpen,
            tone: "blue",
            value: `${classes.length} lớp`,
            label: `${name} đang học`,
            href: pathOf("parent", "schedule"),
          },
          {
            icon: CircleCheck,
            tone: "green",
            value: formatAttendanceRate(data.attendanceStats.rate),
            label: "Chuyên cần",
            href: progress,
          },
          {
            icon: Star,
            tone: "violet",
            value: average === null ? "—" : decimal(average),
            label: "Điểm trung bình",
            href: progress,
          },
          {
            icon: Banknote,
            tone: "amber",
            value: feesReady ? shortMoney(totalOf(unpaidFees(childrenRequests, child._id))) : "—",
            label: `${name} cần đóng`,
            href: pathOf("parent", "payments"),
          },
        ]}
      />
      <OverviewColumns>
        <ChildFeesCard childId={child._id} />
        <ChildGradesCard name={name} grades={grades} />
      </OverviewColumns>
      <ChildInfoCard
        child={child}
        classes={classes}
        summary={grades.summary}
        onOpenDetail={onOpenDetail}
      />
    </div>
  );
}

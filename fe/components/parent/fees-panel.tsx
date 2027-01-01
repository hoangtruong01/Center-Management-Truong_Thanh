"use client";

import Link from "next/link";
import { useState } from "react";
import { OverviewLoading } from "@/components/overview/overview-ui";
import PaidCard from "@/components/payment/paid-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { feeDate, isOverdue, paymentUrl, totalOf, unpaidFees } from "@/lib/payments/fees";
import { useParentDashboardStore } from "@/lib/stores/parent-dashboard-store";
import { usePaymentRequestsStore } from "@/lib/stores/payment-requests-store";
import { cn } from "@/lib/utils";

const money = (amount: number) => `${amount.toLocaleString("vi-VN")} đ`;
const LINK =
  "inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2";

/** Học phí gộp mọi con, lọc được theo con. Mỗi lần thanh toán là cho một con (quy định của BE). */
export default function FeesPanel() {
  const { childrenRequests, isLoading, error, fetchChildrenRequests } = usePaymentRequestsStore();
  const [picked, setPicked] = useState<string | null>(null);
  // Cùng thứ tự với thanh chọn con: con còn học đứng trước.
  const order = useParentDashboardStore((s) => s.data?.children)?.map((c) => c._id) ?? [];
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const filters = [...childrenRequests].sort((a, b) => rank(a.studentId) - rank(b.studentId));
  // Con đang lọc vừa bị bỏ liên kết thì về "Tất cả các con".
  const childId = childrenRequests.some((c) => c.studentId === picked) ? picked : null;
  const fees = unpaidFees(childrenRequests, childId);
  const many = childrenRequests.length > 1;

  if (error) {
    return (
      <Card role="alert" className="p-8 text-center">
        <p className="text-sm text-red-700">Không tải được học phí. {error}</p>
        <Button variant="outline" className="mt-3 min-h-10" onClick={() => void fetchChildrenRequests()}>
          Thử lại
        </Button>
      </Card>
    );
  }
  if (isLoading && childrenRequests.length === 0) {
    return (
      <Card className="overflow-hidden">
        <OverviewLoading>Đang tải học phí...</OverviewLoading>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {many && (
        <div role="group" aria-label="Lọc học phí theo con" className="flex flex-wrap gap-1.5">
          {[{ studentId: null, studentName: "Tất cả các con" }, ...filters].map((c) => {
            const active = c.studentId === childId;
            return (
              <button
                key={c.studentId ?? "all"}
                type="button"
                aria-pressed={active}
                onClick={() => setPicked(c.studentId)}
                className={cn(
                  "min-h-10 rounded-full border px-3.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                  active
                    ? "border-blue-600 bg-blue-50 font-bold text-blue-700"
                    : "border-gray-200 bg-white text-gray-900 hover:bg-gray-50",
                )}
              >
                {c.studentName}
              </button>
            );
          })}
        </div>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-sm text-gray-600">Cần thanh toán</p>
          <p className="text-2xl font-bold text-gray-900">{money(totalOf(fees))}</p>
        </div>
        <Link
          href={childId ? paymentUrl(childId) : "/payment"}
          className={cn(LINK, "border border-gray-300 bg-white text-gray-900 hover:bg-gray-50")}
        >
          Trang thanh toán và lịch sử
        </Link>
      </Card>

      <Card className="overflow-hidden p-0">
        {fees.length === 0 && (
          <p className="p-8 text-center text-sm text-gray-600">Không có khoản cần thanh toán.</p>
        )}
        <ul className="divide-y divide-gray-200">
          {fees.map((fee) => (
            <li key={fee._id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-48">
                <p className="font-bold text-gray-900">
                  {fee.className} · {fee.title}
                </p>
                <p className="text-sm text-gray-600">
                  {many && `${fee.studentName} · `}
                  {fee.dueDate
                    ? `hạn ${feeDate(fee.dueDate)}`
                    : "không có hạn"}
                  {isOverdue(fee) && <span className="font-bold text-red-700"> · Quá hạn</span>}
                </p>
              </div>
              <div className="ml-auto flex items-center gap-3">
                <strong className="whitespace-nowrap text-gray-900">{money(fee.finalAmount)}</strong>
                <Link
                  href={paymentUrl(fee.studentId, fee._id)}
                  aria-label={`Thanh toán ${fee.className} · ${fee.title}${many ? `, ${fee.studentName}` : ""}`}
                  className={cn(LINK, "bg-blue-600 text-white hover:bg-blue-700")}
                >
                  Thanh toán
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <PaidCard
        fees={childrenRequests.flatMap((child) => child.requests)}
        childId={childId}
        showStudent={many}
      />
    </div>
  );
}

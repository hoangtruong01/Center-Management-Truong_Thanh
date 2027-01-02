"use client";

/**
 * Tab "Lịch sử giao dịch" ở /admin/payments, chia trang và lọc ở BE.
 *   GET /payments/admin/all?page=&from=&to=&q=&branchId=
 */
import RevenueByMethod from "@/components/admin/finance/revenue-by-method";
import { paymentMethodLabel, shortPaymentId } from "@/components/admin/payments/reconciliation-tab";
import PagedList from "@/components/paged-list";
import ReceiptButton from "@/components/payment/receipt-button";
import ReceiptTag from "@/components/payment/receipt-tag";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { isDateKey } from "@/lib/date";
import { setUrlFilter, useUrlFilter, useUrlPage } from "@/lib/paging/url-query";
import { paymentStatus } from "@/lib/payments/payment-status";
import { usePagedList } from "@/lib/paging/use-paged-list";
import { defaultPaymentsRange, type AdminPayment, type PaymentsRange } from "@/lib/stores/payments-store";

const HEADINGS = [
  "Mã GD",
  "MSHS",
  "Học sinh",
  "Cơ sở",
  "Môn học",
  "Học phí",
  "Phương thức",
  "Trạng thái",
  "Thời gian",
  "Biên lai",
];

const dayText = (day: string) => day.split("-").reverse().join("/");

/** Khoảng ngày trên đường dẫn; thiếu hoặc không hợp lệ thì 90 ngày gần nhất. */
function useUrlRange(): PaymentsRange {
  const from = useUrlFilter("from", isDateKey);
  const to = useUrlFilter("to", isDateKey);
  return from && to && from <= to ? { from, to } : defaultPaymentsRange();
}

export default function PaymentHistoryTab({ q, branchId }: { q: string; branchId: string }) {
  const page = useUrlPage();
  const range = useUrlRange();
  const list = usePagedList<AdminPayment>("/payments/admin/all", { ...range, q, branchId, page });
  // Máy chủ cũ không trả số biên lai: bỏ cả cột.
  const hasReceipts = !!list.data?.items.some((payment) => payment.receiptNo !== undefined);
  const headings = hasReceipts ? HEADINGS : HEADINGS.slice(0, -1);
  const setRange = (next: Partial<PaymentsRange>) => setUrlFilter({ ...range, ...next });

  return (
    <>
      {/* FIN-02: cùng khoảng ngày với danh sách giao dịch bên dưới */}
      <RevenueByMethod
        from={`${range.from}T00:00:00.000+07:00`}
        to={`${range.to}T23:59:59.999+07:00`}
        periodLabel={`Từ ${dayText(range.from)} đến ${dayText(range.to)}`}
        scopeNote={branchId && "Phần này tính cho toàn trung tâm, chưa lọc theo cơ sở đang chọn."}
      />
      <Card className="p-0 overflow-hidden">
        <div className="flex flex-wrap items-end gap-3 px-4 py-3 border-b border-gray-100">
          <label className="block text-xs font-medium text-gray-600">
            <span className="mb-1 block">Từ ngày</span>
            <Input
              type="date"
              value={range.from}
              max={range.to}
              onChange={(e) => e.target.value && setRange({ from: e.target.value })}
            />
          </label>
          <label className="block text-xs font-medium text-gray-600">
            <span className="mb-1 block">Đến ngày</span>
            <Input
              type="date"
              value={range.to}
              min={range.from}
              onChange={(e) => e.target.value && setRange({ to: e.target.value })}
            />
          </label>
          <Button variant="outline" onClick={() => setUrlFilter({ from: "", to: "" })}>
            90 ngày gần nhất
          </Button>
          {list.data && (
            <p className="text-xs text-gray-500">{list.data.total.toLocaleString("vi-VN")} giao dịch</p>
          )}
        </div>
        <div className="px-4 pb-4">
          <PagedList
            list={list}
            page={page}
            empty={q || branchId ? "Không tìm thấy giao dịch phù hợp" : "Chưa có giao dịch nào"}
            container={(rows) => (
              <div
                role="region"
                aria-label="Bảng giao dịch"
                tabIndex={0}
                className="-mx-4 overflow-x-auto focus-visible:-outline-offset-2"
              >
                <table className="w-full text-sm text-left">
                  <thead className="bg-gray-50 text-gray-700 uppercase">
                    <tr>
                      {headings.map((heading) => (
                        <th key={heading} className="px-3 py-3">
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">{rows}</tbody>
                </table>
              </div>
            )}
          >
            {(payment) => <PaymentRow key={payment._id} payment={payment} hasReceipts={hasReceipts} />}
          </PagedList>
        </div>
      </Card>
    </>
  );
}

function PaymentRow({ payment: p, hasReceipts }: { payment: AdminPayment; hasReceipts: boolean }) {
  const status = paymentStatus(p.status);
  return (
    <tr className="hover:bg-gray-50">
      <td className="px-3 py-3 font-mono text-xs">{shortPaymentId(p._id)}</td>
      <td className="px-3 py-3 font-mono text-xs text-blue-600 font-medium">{p.studentId?.studentCode || "-"}</td>
      <td className="px-3 py-3">
        <p className="min-w-24 font-medium text-gray-900">{p.studentId?.name || "—"}</p>
        <p className="text-xs text-gray-500">{p.studentId?.email}</p>
      </td>
      <td className="px-3 py-3 text-gray-700">{p.branchName || "-"}</td>
      <td className="px-3 py-3 text-gray-700">{p.subjectName || "-"}</td>
      <td className="px-3 py-3 whitespace-nowrap font-bold">{p.amount.toLocaleString("vi-VN")} đ</td>
      <td className="px-3 py-3">{paymentMethodLabel(p.method)}</td>
      <td className="px-3 py-3">
        <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${status.look}`}>
          {status.label}
        </span>
        {(p.status === "cancelled" || p.status === "failed") && p.failReason && (
          <p className="mt-1 max-w-55 text-xs text-gray-500 line-clamp-2" title={p.failReason}>
            {p.failReason}
          </p>
        )}
      </td>
      <td className="px-3 py-3 text-gray-500">{new Date(p.createdAt).toLocaleString("vi-VN")}</td>
      {hasReceipts && (
        <td className="px-3 py-3">
          {p.receiptNo ? (
            <div className="flex flex-col items-start gap-2">
              <ReceiptTag payment={p} />
              <ReceiptButton payment={p} />
            </div>
          ) : (
            "-"
          )}
        </td>
      )}
    </tr>
  );
}

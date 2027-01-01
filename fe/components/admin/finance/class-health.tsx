import { RiskBadge, type RiskLevel } from "@/components/admin/finance/risk-badge";
import { Card } from "@/components/ui/card";
import type { ClassFinancialHealthItem, WeeklyClassFinancialReport } from "@/lib/stores/finance-store";
import { signedMoney } from "@/lib/overview/text";
import { cn } from "@/lib/utils";

/** Số lớp theo mức rủi ro và công nợ, tính theo tuần. */
export function WeeklyReport({ report }: { report: WeeklyClassFinancialReport | null }) {
  const summary = report?.summary;
  const rows: [label: string, value: string | number, isBad?: boolean][] = [
    ["Tổng lớp", summary?.totalClasses ?? 0],
    ["Nguy cơ cao", summary?.red ?? 0, Boolean(summary?.red)],
    ["Cần theo dõi", summary?.yellow ?? 0],
    ["Ổn định", summary?.green ?? 0],
    ["Công nợ", signedMoney(summary?.totalOutstanding ?? 0)],
    ["Nợ quá hạn", signedMoney(summary?.totalOverdueDebt ?? 0), Boolean(summary?.totalOverdueDebt)],
  ];
  return (
    <Card className="p-5">
      <h2 className="font-bold text-gray-900">Báo cáo lớp theo tuần</h2>
      <p className="mb-2 text-[13px] text-gray-600">
        {report?.generatedAt ? `Cập nhật ${new Date(report.generatedAt).toLocaleString("vi-VN")}` : "Chưa có dữ liệu"}
      </p>
      <dl className="divide-y divide-gray-100 text-sm">
        {rows.map(([label, value, isBad]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-gray-600">{label}</dt>
            <dd className={`font-bold tabular-nums ${isBad ? "text-red-700" : "text-gray-900"}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

export type RiskFilter = "all" | RiskLevel;

interface ClassHealthProps {
  items: ClassFinancialHealthItem[];
  filter: RiskFilter;
  onFilter: (filter: RiskFilter) => void;
}

const HEAD = "px-2 py-2 text-right font-semibold text-gray-600";
const CELL = "whitespace-nowrap px-2 py-2.5 text-right tabular-nums";

/** Mười đợt thu đầu, theo thứ tự máy chủ trả về. */
export function ClassHealth({ items, filter, onFilter }: ClassHealthProps) {
  return (
    <Card className="min-w-0 p-5 lg:col-span-2">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-gray-900">Sức khỏe tài chính lớp</h2>
        <select
          aria-label="Lọc theo mức rủi ro"
          value={filter}
          onChange={(e) => onFilter(e.target.value as RiskFilter)}
          className="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <option value="all">Tất cả mức rủi ro</option>
          <option value="red">Nguy cơ cao</option>
          <option value="yellow">Cần theo dõi</option>
          <option value="green">Ổn định</option>
        </select>
      </div>
      <div
        role="region"
        aria-label="Sức khỏe tài chính lớp"
        tabIndex={0}
        className="overflow-x-auto rounded-lg text-[13px] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className={cn(HEAD, "text-left")}>Lớp</th>
              <th className={HEAD}>Thu</th>
              <th className={HEAD}>Lãi</th>
              <th className={HEAD}>Nợ quá hạn</th>
              <th className={cn(HEAD, "hidden sm:table-cell")}>Rủi ro</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-gray-600">
                  Chưa có dữ liệu.
                </td>
              </tr>
            )}
            {items.slice(0, 10).map(({ classRequestId, className, dueDate, paidCount, waivedCount = 0, totalStudents, snapshot }) => (
              <tr key={classRequestId} className="border-b border-gray-100 last:border-0">
                <td className="min-w-40 px-2 py-2.5">
                  <p className="font-semibold text-gray-900">{className}</p>
                  {/* Một lớp có nhiều đợt thu: ghi hạn nộp để phân biệt các dòng */}
                  <p className="text-gray-600">
                    {dueDate
                      ? `Đợt thu hạn ${new Date(dueDate).toLocaleDateString("vi-VN")}`
                      : "Đợt thu chưa có hạn nộp"}
                    {" · "}
                    {paidCount}/{totalStudents - waivedCount} đã đóng
                  </p>
                  {/* Điện thoại: cột Rủi ro bị khuất bên phải nên để nhãn ở đây */}
                  <p className="mt-1 sm:hidden">
                    <RiskBadge level={snapshot.riskLevel} />
                  </p>
                </td>
                <td className={CELL}>{signedMoney(snapshot.collectedRevenue)}</td>
                <td className={`${CELL} ${snapshot.actualProfit < 0 ? "font-semibold text-red-700" : ""}`}>
                  {signedMoney(snapshot.actualProfit)}
                </td>
                <td className={`${CELL} ${snapshot.overdueDebtAmount > 0 ? "font-semibold text-red-700" : ""}`}>
                  {signedMoney(snapshot.overdueDebtAmount)}
                </td>
                <td className={cn(CELL, "hidden sm:table-cell")}>
                  <RiskBadge level={snapshot.riskLevel} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

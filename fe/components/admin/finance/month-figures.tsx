"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card } from "@/components/ui/card";
import { decimal } from "@/lib/decimal";
import { useReducedMotion } from "@/lib/motion";
import { signedMoney } from "@/lib/overview/text";
import type { FinanceDashboard } from "@/lib/stores/finance-store";
import { cn } from "@/lib/utils";

const TICK = { fontSize: 12, fill: "var(--color-gray-600)" };

/** Cột thu và chi của từng tháng, đơn vị triệu đồng. Số từng tháng có ở bảng Chi tiết theo tháng. */
export function MonthChart({ chart, year }: { chart: FinanceDashboard["chart"]; year: number }) {
  const isAnimated = !useReducedMotion();
  const rows = chart.revenueByMonth.map(({ month, amount }, index) => ({
    month: `T${month}`,
    thu: amount / 1_000_000,
    chi: (chart.expenseByMonth[index]?.amount ?? 0) / 1_000_000,
  }));
  return (
    <Card className="min-w-0 p-5">
      <h2 className="font-bold text-gray-900">Thu/Chi theo tháng</h2>
      <p className="mb-4 text-[13px] text-gray-600">Năm {year}, đơn vị triệu đồng</p>
      {rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-gray-600">Chưa có dữ liệu</p>
      ) : (
        <div aria-hidden className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} accessibilityLayer={false} margin={{ left: -16 }} barGap={2}>
              <CartesianGrid vertical={false} stroke="var(--color-gray-200)" />
              <XAxis dataKey="month" tick={TICK} tickLine={false} />
              <YAxis tick={TICK} tickFormatter={decimal} tickLine={false} axisLine={false} />
              <Tooltip formatter={(value: number) => `${decimal(value)} tr`} />
              <Legend
                iconType="square"
                formatter={(name: string) => <span className="text-[13px] text-gray-700">{name}</span>}
              />
              <Bar isAnimationActive={isAnimated} dataKey="thu" fill="var(--color-blue-600)" radius={[4, 4, 0, 0]} name="Thu" />
              <Bar isAnimationActive={isAnimated} dataKey="chi" fill="var(--color-red-500)" radius={[4, 4, 0, 0]} name="Chi" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

const HEAD = "px-2 py-2.5 text-right font-semibold text-gray-600 sm:px-4";
const CELL = "whitespace-nowrap px-2 py-2.5 text-right tabular-nums sm:px-4";

export function MonthTable({ rows }: { rows: FinanceDashboard["detailByMonth"] }) {
  return (
    <Card className="min-w-0 p-5">
      <h2 className="mb-2 font-bold text-gray-900">Chi tiết theo tháng</h2>
      <div
        role="region"
        aria-label="Chi tiết theo tháng"
        tabIndex={0}
        className="overflow-x-auto rounded-lg text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className={cn(HEAD, "text-left")}>Tháng</th>
              <th className={HEAD}>Thu</th>
              <th className={HEAD}>Chi</th>
              <th className={HEAD}>Lợi nhuận</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ month, revenue, expense, profit }) => (
              <tr key={month} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                <td className={cn(CELL, "text-left font-medium text-gray-900")}>Tháng {month}</td>
                <td className={CELL}>{signedMoney(revenue)}</td>
                <td className={CELL}>{signedMoney(expense)}</td>
                <td className={`${CELL} font-semibold ${profit < 0 ? "text-red-700" : "text-gray-900"}`}>
                  {signedMoney(profit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

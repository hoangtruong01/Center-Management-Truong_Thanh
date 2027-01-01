"use client";

import { Plus, TriangleAlert } from "lucide-react";
import { AllPausedNote, isPaused, ReopenLink, type BranchChoice } from "@/components/admin/branch-choices";
import { ClassHealth, WeeklyReport, type RiskFilter } from "@/components/admin/finance/class-health";
import { MonthChart, MonthTable } from "@/components/admin/finance/month-figures";
import RevenueByMethod, { vnYearRange } from "@/components/admin/finance/revenue-by-method";
import ExpenseModal from "@/components/modals/expense-modal";
import { StatStrip } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/icon";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import SubjectDonut from "@/components/ui/subject-donut";
import { reportYears } from "@/lib/date";
import { signedMoney } from "@/lib/overview/text";
import type {
  ClassFinancialHealthItem,
  Expense,
  FinanceDashboard,
  WeeklyClassFinancialReport,
} from "@/lib/stores/finance-store";

interface FinanceTabProps {
  selectedBranch: string;
  setSelectedBranch: (id: string) => void;
  selectedYear: number;
  setSelectedYear: (year: number) => void;
  branches: BranchChoice[];
  financeLoading: boolean;
  financeError: string | null;
  clearFinanceError: () => void;
  fetchDashboard: (branch: string, year: number) => Promise<void>;
  financeDashboard: FinanceDashboard | null;
  weeklyClassReport: WeeklyClassFinancialReport | null;
  classHealthRiskFilter: RiskFilter;
  setClassHealthRiskFilter: (filter: RiskFilter) => void;
  classHealth: ClassFinancialHealthItem[];
  expenses: Expense[];
  handleDeleteExpense: (id: string) => Promise<void>;
  setShowExpenseModal: (show: boolean) => void;
  showExpenseModal: boolean;
  handleAddExpense: (data: { amount: number; description: string; expenseDate: string }) => Promise<void>;
}

const SELECT =
  "nice-select min-h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

export default function FinanceTab({
  selectedBranch,
  setSelectedBranch,
  selectedYear,
  setSelectedYear,
  branches,
  financeLoading,
  financeError,
  clearFinanceError,
  fetchDashboard,
  financeDashboard,
  weeklyClassReport,
  classHealthRiskFilter,
  setClassHealthRiskFilter,
  classHealth,
  setShowExpenseModal,
  showExpenseModal,
  handleAddExpense,
}: FinanceTabProps) {
  const isOneBranch = selectedBranch !== "ALL";
  const isBranchPaused = branches.some((b) => b._id === selectedBranch && isPaused(b));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-48 text-sm font-medium text-gray-700">
          <span className="mb-1 block">Chọn cơ sở</span>
          <select
            aria-label="Chọn cơ sở"
            value={selectedBranch}
            onChange={(e) => setSelectedBranch(e.target.value)}
            className={SELECT}
          >
            <option value="ALL">Tất cả cơ sở</option>
            {branches.map(({ _id, name }) => (
              <option key={_id} value={_id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="w-28 text-sm font-medium text-gray-700">
          <span className="mb-1 block">Năm</span>
          <select
            aria-label="Năm"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className={SELECT}
          >
            {reportYears().map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
        {/* Khoản chi luôn thuộc một cơ sở, nên phải chọn cơ sở trước */}
        {isOneBranch && !isBranchPaused && financeDashboard && !financeError && (
          <Button className="min-h-10" onClick={() => setShowExpenseModal(true)}>
            <Plus className="h-4 w-4" aria-hidden /> Thêm chi phí
          </Button>
        )}
      </div>

      {isBranchPaused ? (
        <p role="status" className="text-sm text-amber-800">
          Cơ sở này đang tạm ngưng nên không thêm được chi phí mới. <ReopenLink />
        </p>
      ) : (
        <AllPausedNote branches={branches} />
      )}

      {financeLoading && <FinanceSkeleton />}

      {financeError && !financeLoading && (
        <Card role="alert" className="flex flex-col items-center gap-3 p-8 text-center">
          <IconTile icon={TriangleAlert} tone="red" />
          <p className="font-medium text-gray-900">{financeError}</p>
          <Button
            onClick={() => {
              clearFinanceError();
              fetchDashboard(selectedBranch, selectedYear);
            }}
          >
            Thử lại
          </Button>
        </Card>
      )}

      {!financeLoading && !financeError && financeDashboard && (
        <>
          <StatStrip
            stats={[
              { label: "Tổng thu", value: signedMoney(financeDashboard.summary.totalRevenue) },
              { label: "Tổng chi", value: signedMoney(financeDashboard.summary.totalExpense) },
              {
                label: "Lợi nhuận (thu trừ chi)",
                value: (
                  <span className={financeDashboard.summary.profit < 0 ? "text-red-700" : undefined}>
                    {signedMoney(financeDashboard.summary.profit)}
                  </span>
                ),
              },
            ]}
          />

          <div className="grid gap-4 lg:grid-cols-3">
            <WeeklyReport report={weeklyClassReport} />
            <ClassHealth items={classHealth} filter={classHealthRiskFilter} onFilter={setClassHealthRiskFilter} />
          </div>

          {/* FIN-02: doanh thu theo phương thức, cùng năm đang xem */}
          <RevenueByMethod
            {...vnYearRange(selectedYear)}
            periodLabel={`Năm ${selectedYear}`}
            scopeNote={
              isOneBranch
                ? "Phần chia theo phương thức đang tính cho toàn trung tâm, chưa lọc theo cơ sở."
                : undefined
            }
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <MonthChart chart={financeDashboard.chart} year={selectedYear} />
            <Card className="min-w-0 p-5">
              <h2 className="mb-4 font-bold text-gray-900">Thu theo môn học</h2>
              <SubjectDonut
                items={financeDashboard.revenueBySubject.map(({ subject, amount }) => ({ name: subject, value: amount }))}
                format={signedMoney}
              />
            </Card>
          </div>

          <MonthTable rows={financeDashboard.detailByMonth} />
        </>
      )}

      <ExpenseModal
        isOpen={showExpenseModal}
        branchId={selectedBranch}
        onClose={() => setShowExpenseModal(false)}
        onSubmit={handleAddExpense}
      />
    </div>
  );
}

function FinanceSkeleton() {
  return (
    <SkeletonRegion label="Đang tải dữ liệu tài chính..." className="space-y-4">
      <Skeleton className="h-[74px] rounded-[20px]" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-72 rounded-[20px]" />
        <Skeleton className="h-72 rounded-[20px] lg:col-span-2" />
      </div>
      <Skeleton className="h-36 rounded-[20px]" />
    </SkeletonRegion>
  );
}

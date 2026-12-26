"use client";

/**
 * FIN-02.WEB: doanh thu chia theo phương thức, đọc khoá mới của
 * `GET /payments/admin/finance-overview` (byMethod.PAYOS, byMethod.CASH, summary.scholarshipAmount).
 * Cùng nguồn RevenueService với tab Tổng quan và tab Tài chính nên số khớp nhau
 * khi cùng khoảng thời gian.
 */
import { useEffect, useState } from "react";
import api from "@/lib/api";
import { Card } from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils";
import { logWarn } from "@/lib/log";
import type { FinanceOverview } from "@/lib/stores/payments-store";

interface Props {
  /** ISO có múi giờ, vd. "2026-01-01T00:00:00+07:00". */
  from: string;
  /** ISO có múi giờ, tính trọn mốc này. */
  to: string;
  /** Mô tả khoảng đang xem, vd. "Năm 2026", "Tháng 12/2026". */
  periodLabel: string;
  /** Ghi chú phạm vi khi màn đang lọc theo cơ sở mà số liệu này là toàn trung tâm. */
  scopeNote?: string;
}

/** Khoảng [đầu năm, cuối năm] theo giờ VN. */
export function vnYearRange(year: number): { from: string; to: string } {
  return {
    from: `${year}-01-01T00:00:00.000+07:00`,
    to: `${year}-12-31T23:59:59.999+07:00`,
  };
}

/** Khoảng [đầu tháng, cuối tháng] theo giờ VN; month 1–12. */
export function vnMonthRange(year: number, month: number): { from: string; to: string } {
  const mm = String(month).padStart(2, "0");
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${year}-${mm}-01T00:00:00.000+07:00`,
    to: `${year}-${mm}-${String(lastDay).padStart(2, "0")}T23:59:59.999+07:00`,
  };
}

export default function RevenueByMethod({ from, to, periodLabel, scopeNote }: Props) {
  // Kết quả gắn với khoảng đã hỏi; đổi khoảng thì coi như đang tải cho tới khi có kết quả mới.
  const rangeKey = `${from}|${to}`;
  const [result, setResult] = useState<{
    key: string;
    data: FinanceOverview | null;
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .get<FinanceOverview>("/payments/admin/finance-overview", { params: { from, to } })
      .then((res) => {
        if (alive) setResult({ key: rangeKey, data: res.data, failed: false });
      })
      .catch((err: unknown) => {
        logWarn("Không tải được doanh thu theo phương thức", err);
        if (alive) setResult({ key: rangeKey, data: null, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [from, to, rangeKey]);

  const current = result?.key === rangeKey ? result : null;
  const loading = current === null;
  const failed = current?.failed ?? false;
  const data = current?.data ?? null;

  const payos = data?.byMethod.PAYOS ?? 0;
  const cash = data?.byMethod.CASH ?? 0;
  const scholarship = data?.summary.scholarshipAmount ?? data?.byMethod.SCHOLARSHIP ?? 0;

  const items = [
    { label: "Chuyển khoản (PayOS)", value: payos, tone: "text-blue-700" },
    { label: "Tiền mặt", value: cash, tone: "text-emerald-700" },
    { label: "Học bổng (không tính doanh thu)", value: scholarship, tone: "text-gray-500" },
  ];

  return (
    <Card className="p-5 bg-white border border-gray-100 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <p className="font-semibold text-gray-800">Doanh thu theo phương thức</p>
        <p className="text-xs text-gray-500">
          {periodLabel} · Toàn trung tâm
        </p>
      </div>

      {failed ? (
        <p className="text-sm text-red-600">Không tải được số liệu, vui lòng thử lại sau.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {items.map((item) => (
            <div key={item.label} className="rounded-xl bg-gray-50 px-4 py-3">
              <p className="text-xs text-gray-600">{item.label}</p>
              <p className={`text-lg font-bold mt-1 ${item.tone}`}>
                {loading ? "…" : formatCurrency(item.value)}
              </p>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-gray-500 mt-3">
        Không gồm giao dịch trùng đang chờ đối soát.
        {scopeNote ? ` ${scopeNote}` : ""}
      </p>
    </Card>
  );
}

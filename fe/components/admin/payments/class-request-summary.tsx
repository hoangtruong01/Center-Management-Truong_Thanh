import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { useGet } from "@/lib/paging/use-get";
import { cn } from "@/lib/utils";

/** GET /payment-requests/class/summary: tính trên mọi khoản khớp bộ lọc, không tính khoản đã huỷ. */
export interface ClassRequestTotals {
  requestCount: number;
  totalCollected: number;
  /** Số lượt học sinh chưa trả. */
  unpaidCount: number;
  /** Mọi lớp của trung tâm, không theo bộ lọc. */
  classCount: number;
}

const CARDS: { label: string; look: string; value: (totals: ClassRequestTotals) => string }[] = [
  { label: "Tổng yêu cầu", look: "from-blue-500 to-indigo-600", value: (t) => count(t.requestCount) },
  { label: "Đã thu", look: "from-green-500 to-emerald-600", value: (t) => `${count(t.totalCollected)} đ` },
  { label: "Chờ thanh toán", look: "from-yellow-500 to-orange-500", value: (t) => count(t.unpaidCount) },
  { label: "Lớp học", look: "from-purple-500 to-pink-600", value: (t) => count(t.classCount) },
];

const count = (n: number) => n.toLocaleString("vi-VN");

interface ClassRequestSummaryProps {
  summary: ReturnType<typeof useGet<ClassRequestTotals>>;
  /** Cơ sở đang lọc; không có thì là mọi cơ sở. */
  branchName?: string;
}

/** Bốn thẻ số ở đầu tab Yêu cầu đóng tiền. Tải hỏng thì hiện "—", không hiện số cũ hay số 0. */
export default function ClassRequestSummary({ summary, branchName }: ClassRequestSummaryProps) {
  const { data, error, loading, retry } = summary;
  return (
    <div className="space-y-2">
      <div
        aria-busy={loading}
        className={cn("grid grid-cols-2 md:grid-cols-4 gap-4", loading && data && "opacity-60")}
      >
        {CARDS.map(({ label, look, value }) => (
          <Card key={label} className={cn("p-4 bg-linear-to-br text-white", look)}>
            <p className="text-sm opacity-90">{label}</p>
            <p className="text-xl sm:text-2xl font-bold">{error ? "—" : data ? value(data) : "…"}</p>
          </Card>
        ))}
      </div>
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
          Chưa tải được các số tổng.
          <Button variant="outline" size="sm" onClick={retry}>
            Tải lại số tổng
          </Button>
        </div>
      )}
      {branchName && (
        <p className="text-sm text-gray-600">
          Ba số đầu tính theo cơ sở của lớp ({branchName}), có thể khác báo cáo doanh thu vì báo cáo
          tính theo cơ sở của học sinh. Số lớp học là của cả trung tâm.
        </p>
      )}
    </div>
  );
}

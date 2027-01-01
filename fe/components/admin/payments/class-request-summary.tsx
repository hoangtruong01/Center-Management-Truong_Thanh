import { StatStrip } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import type { useGet } from "@/lib/paging/use-get";
import { cn } from "@/lib/utils";

/** GET /payment-requests/class/summary: tính trên mọi khoản khớp bộ lọc. Khoản đã huỷ chỉ tính ở totalCollected. */
export interface ClassRequestTotals {
  requestCount: number;
  /** Gồm cả tiền đã nhận của các khoản đã huỷ, nên có thể lớn hơn tổng các dòng đang hiện. */
  totalCollected: number;
  /** Số lượt học sinh chưa trả. */
  unpaidCount: number;
  /** Mọi lớp của trung tâm, không theo bộ lọc. */
  classCount: number;
}

const STATS: { label: string; value: (totals: ClassRequestTotals) => string }[] = [
  { label: "Tổng yêu cầu", value: (t) => count(t.requestCount) },
  { label: "Đã thu", value: (t) => `${count(t.totalCollected)} đ` },
  { label: "Chờ thanh toán", value: (t) => count(t.unpaidCount) },
  { label: "Lớp học", value: (t) => count(t.classCount) },
];

const count = (n: number) => n.toLocaleString("vi-VN");

interface ClassRequestSummaryProps {
  summary: ReturnType<typeof useGet<ClassRequestTotals>>;
  /** Cơ sở đang lọc; không có thì là mọi cơ sở. */
  branchName?: string;
  /** Danh sách bên dưới đang hiện cả khoản đã huỷ. */
  showCancelled: boolean;
}

/** Dải bốn số ở đầu tab Yêu cầu đóng tiền. Tải hỏng thì hiện "—", không hiện số cũ hay số 0. */
export default function ClassRequestSummary({ summary, branchName, showCancelled }: ClassRequestSummaryProps) {
  const { data, error, loading, retry } = summary;
  return (
    <div className="space-y-2">
      <div aria-busy={loading} className={cn(loading && data && "opacity-60")}>
        <StatStrip
          stats={STATS.map(({ label, value }) => ({ label, value: error ? "—" : data ? value(data) : "…" }))}
        />
      </div>
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
          Chưa tải được các số tổng.
          <Button variant="outline" size="sm" onClick={retry}>
            Tải lại số tổng
          </Button>
        </div>
      )}
      {!error && !showCancelled && (
        <p className="text-sm text-gray-600">Đã thu gồm cả tiền đã nhận của các khoản thu đã huỷ.</p>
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

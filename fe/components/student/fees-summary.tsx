import Link from "next/link";
import { WalletCards } from "lucide-react";
import { StatStrip } from "@/components/overview/overview-ui";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/icon";
import { money } from "@/lib/overview/text";

interface FeesSummaryProps {
  pending: number;
  paid: number;
  scholarship: string;
}

/** Màn Học phí của học sinh. Đóng tiền và xem lịch sử ở trang thanh toán. */
export default function FeesSummary({ pending, paid, scholarship }: FeesSummaryProps) {
  return (
    <div className="space-y-4">
      <StatStrip
        stats={[
          { label: "Chờ thanh toán", value: money(pending) },
          { label: "Đã thanh toán", value: money(paid) },
          { label: "Học bổng", value: scholarship },
        ]}
      />
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <IconTile icon={WalletCards} />
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="font-bold text-gray-900">Quản lý thanh toán học phí</h2>
          <p className="text-[13px] text-gray-600">Xem và thanh toán các yêu cầu đóng tiền từ trung tâm</p>
        </div>
        <Link
          href="/payment"
          className="inline-flex min-h-10 items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
        >
          Trang thanh toán và lịch sử
        </Link>
      </Card>
    </div>
  );
}

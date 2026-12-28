import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Icon } from "@/components/ui/icon";
import { money } from "@/lib/overview/text";

/** Dải đỏ nhắc học phí chưa đóng, ở đầu mọi mục. */
export default function FeeBanner({
  count,
  amount,
  whom = "",
}: {
  count: number;
  amount: number;
  /** Vd. "cho con". */
  whom?: string;
}) {
  return (
    <Link
      href="/payment"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-[20px] bg-red-100 px-4 py-3 text-sm text-red-700 transition-colors hover:bg-red-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
    >
      <Icon icon={TriangleAlert} className="h-[22px] w-[22px]" />
      <span className="min-w-0 flex-1 basis-48">
        <b className="block">Thông báo học phí</b>
        Bạn có <b>{count}</b> khoản cần thanh toán{whom && ` ${whom}`}. Tổng tiền: <b>{money(amount)}</b>
      </span>
      <span className="inline-flex min-h-10 items-center rounded-lg bg-red-600 px-4 font-semibold text-white">
        Thanh toán ngay
      </span>
    </Link>
  );
}

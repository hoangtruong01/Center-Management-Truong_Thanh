import { ChevronRight } from "lucide-react";
import { ACTION } from "@/components/admin/payments/charge-actions";
import { formatDateTime } from "@/lib/date";
import { vnd, type ChargeAdjustment } from "@/lib/payments/charge";
import { feeDate } from "@/lib/payments/fees";

const day = (value: ChargeAdjustment["from"]) => (value === null ? "chưa có hạn" : feeDate(String(value)));

function Change({ action, from, to }: ChargeAdjustment) {
  if (action === "waive") return <>Miễn khoản {vnd(Number(from))}</>;
  if (action === "unwaive") {
    return (
      <>
        Khoản trở lại <b>{vnd(Number(to))}</b>
      </>
    );
  }
  const text = action === "extend" ? day : (value: ChargeAdjustment["from"]) => vnd(Number(value));
  return (
    <>
      {action === "extend" && "Hạn đóng: "}
      {text(from)}
      <ChevronRight className="mx-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />
      <span className="sr-only">đổi thành </span>
      <b>{text(to)}</b>
    </>
  );
}

/** Lịch sử sửa một khoản, mới nhất trước. Chỉ admin thấy. */
export default function ChargeHistory({ id, items }: { id: string; items: ChargeAdjustment[] }) {
  return (
    <ol id={id} className="mt-3 w-full space-y-3 rounded-xl bg-gray-50 px-4 py-3 text-sm">
      {[...items].reverse().map((item) => (
        <li key={`${item.at}-${item.action}`} className="border-l-2 border-blue-600 pl-3">
          <p className="font-bold text-gray-900">{ACTION[item.action].label}</p>
          <p className="text-gray-900">
            <Change {...item} />
          </p>
          <p className="text-[13px] text-gray-600">
            {(typeof item.by === "object" && item.by?.name) || "Quản trị"} · {formatDateTime(item.at)}
          </p>
          <p className="wrap-break-word text-gray-900">Lý do: {item.reason}</p>
        </li>
      ))}
    </ol>
  );
}

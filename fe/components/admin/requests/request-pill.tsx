import { closedText, isClosed, TYPE_LABEL, typeText, type RequestItem } from "@/lib/approvals/requests";

const GREY = "bg-gray-200 text-gray-700";
const TYPE_COLOR = {
  contact: GREY,
  password_reset: "bg-amber-100 text-amber-900",
  register: "bg-green-100 text-green-800",
  leave_request: "bg-violet-100 text-violet-800",
};

/** Trong danh sách: loại, hoặc kết quả nếu đã đóng. `full`: loại kèm chủ đề, ở phần chi tiết. */
export default function RequestPill({ request, full }: { request: RequestItem; full?: boolean }) {
  const closed = !full && isClosed(request);
  return (
    <span
      className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-bold ${closed ? GREY : TYPE_COLOR[request.type]}`}
    >
      {closed ? closedText(request) : full ? typeText(request) : TYPE_LABEL[request.type]}
    </span>
  );
}

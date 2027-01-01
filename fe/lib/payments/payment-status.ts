interface StatusLook {
  label: string;
  look: string;
}

const IN_PROGRESS = { label: "Đang xử lý", look: "bg-yellow-100 text-yellow-800" };
const STATUS: Partial<Record<string, StatusLook>> = {
  success: { label: "Thành công", look: "bg-green-100 text-green-800" },
  pending: IN_PROGRESS,
  init: IN_PROGRESS,
  pending_cash: { label: "Chờ nộp tiền mặt", look: "bg-amber-100 text-amber-800" },
  cancelled: { label: "Đã huỷ", look: "bg-gray-100 text-gray-700" },
  failed: { label: "Thất bại", look: "bg-red-100 text-red-800" },
};

/** Nhãn và màu trạng thái giao dịch, dùng chung cho quản trị, học sinh và phụ huynh. */
export const paymentStatus = (status: string): StatusLook =>
  STATUS[status] ?? { label: status, look: "bg-red-100 text-red-800" };

import { BadgeCheck, CalendarClock, Pencil, RefreshCw, type LucideIcon } from "lucide-react";
import type { ChargeAction } from "@/lib/payments/charge";

interface ActionText {
  /** Tên trong menu và trong lịch sử. */
  label: string;
  icon: LucideIcon;
  title: string;
  submit: string;
  example: string;
  /** Câu cuối hộp: gia đình sẽ thấy gì. */
  notice: string;
  done: (name: string) => string;
}

const LINK_DEAD = "Nếu gia đình đang mở link thanh toán của khoản này thì link đó hết hiệu lực.";

export const ACTION: Record<ChargeAction, ActionText> = {
  adjust: {
    label: "Điều chỉnh số tiền",
    icon: Pencil,
    title: "Điều chỉnh số tiền",
    submit: "Lưu số tiền mới",
    example: "Ví dụ: em nghỉ 2 buổi do trung tâm đổi lịch",
    notice: `${LINK_DEAD} Gia đình được báo số tiền mới, không kèm lý do.`,
    done: (name) => `Đã đổi số tiền của ${name}`,
  },
  waive: {
    label: "Miễn",
    icon: BadgeCheck,
    title: "Miễn khoản thu",
    submit: "Miễn khoản này",
    example: "Ví dụ: hỗ trợ gia đình khó khăn",
    notice: `${LINK_DEAD} Gia đình được báo khoản này đã được miễn, không kèm lý do.`,
    done: (name) => `Đã miễn khoản của ${name}`,
  },
  extend: {
    label: "Gia hạn",
    icon: CalendarClock,
    title: "Gia hạn",
    submit: "Lưu hạn mới",
    example: "Ví dụ: gia đình xin đóng muộn",
    notice:
      "Số tiền không đổi nên link thanh toán đang mở vẫn dùng được. Gia đình được báo hạn mới, không kèm lý do.",
    done: (name) => `Đã gia hạn cho ${name}`,
  },
  unwaive: {
    label: "Bỏ miễn",
    icon: RefreshCw,
    title: "Bỏ miễn khoản thu",
    submit: "Bỏ miễn khoản này",
    example: "Ví dụ: chọn nhầm học sinh",
    notice: "Gia đình được báo số tiền phải đóng, không kèm lý do.",
    done: (name) => `Đã bỏ miễn khoản của ${name}`,
  },
};

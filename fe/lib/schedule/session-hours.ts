/** Khung giờ cho buổi học tạo mới hoặc đổi giờ. Dùng chung cho form buổi học và hộp "Hủy + bù". */
import { normalizeHHMM } from "@/lib/schedule/cancelled-slots";

export const EARLIEST_START = "07:00";
export const LATEST_START = "20:00";
export const LATEST_END = "22:00";

/** Nhận giờ "HH:mm"; trường trống thì không xét. Object rỗng khi hợp lệ. */
export function sessionHoursErrors(
  startTime: string,
  endTime: string,
): { startTime?: string; endTime?: string } {
  const start = normalizeHHMM(startTime);
  const end = normalizeHHMM(endTime);
  const errors: { startTime?: string; endTime?: string } = {};

  if (start && start < EARLIEST_START) {
    errors.startTime = `Giờ bắt đầu phải từ ${EARLIEST_START} trở đi`;
  } else if (start > LATEST_START) {
    errors.startTime = `Giờ bắt đầu không được sau ${LATEST_START}`;
  }
  if (end && end < EARLIEST_START) {
    errors.endTime = `Giờ kết thúc không được trước ${EARLIEST_START}`;
  } else if (end > LATEST_END) {
    errors.endTime = `Giờ kết thúc phải trước hoặc bằng ${LATEST_END}`;
  }
  return errors;
}

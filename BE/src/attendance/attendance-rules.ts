import {
  addActiveTime,
  subtractActiveTime,
} from '../maintenance/maintenance-periods';
import { addDaysToDateKey, vnDateKey, vnDateTime } from '../utils/vn-time';

/** ATT-02: các mốc điểm danh. Đổi bằng biến môi trường, giá trị sai thì dùng mặc định. */
export interface AttendanceRules {
  /** Buổi xong bao nhiêu phút mà chưa điểm danh đủ thì nhắc giáo viên. */
  remindMinutes: number;
  /** Buổi xong bao nhiêu phút thì em chưa được điểm danh mới tính là vắng. */
  graceMinutes: number;
  /** Giáo viên sửa được đến hết ngày thứ mấy sau ngày học. */
  editDays: number;
}

const wholeNumber = (raw: string | undefined, fallback: number): number =>
  raw !== undefined && /^\d+$/.test(raw.trim()) ? Number(raw) : fallback;

export const attendanceRules = (): AttendanceRules => ({
  remindMinutes: wholeNumber(process.env.ATTENDANCE_REMIND_MINUTES, 10),
  graceMinutes: wholeNumber(process.env.ATTENDANCE_GRACE_MINUTES, 120),
  editDays: wholeNumber(process.env.ATTENDANCE_EDIT_DAYS, 7),
});

/**
 * Từ lúc này, em chưa được điểm danh ở buổi kết thúc lúc `endTime` mới tính là vắng. Không đếm lúc bảo
 * trì, vì khi đó giáo viên không điểm danh được (PLT-20).
 */
export const autoAbsentAt = (endTime: Date | string): Date =>
  new Date(
    addActiveTime(
      new Date(endTime).getTime(),
      attendanceRules().graceMinutes * 60_000,
    ),
  );

/** Buổi kết thúc muộn nhất mà tới `now` đã quá hạn tự ghi vắng được ít nhất `minutes` phút. */
export const overdueSince = (now: Date, minutes = 0): Date =>
  new Date(
    subtractActiveTime(
      now.getTime(),
      (attendanceRules().graceMinutes + minutes) * 60_000,
    ),
  );

/** Từ lúc này giáo viên không sửa được buổi học ngày `classDay` nữa: 00:00 giờ VN. */
export const attendanceLockedAt = (classDay: Date | string): Date =>
  vnDateTime(
    addDaysToDateKey(vnDateKey(classDay), attendanceRules().editDays + 1),
  );

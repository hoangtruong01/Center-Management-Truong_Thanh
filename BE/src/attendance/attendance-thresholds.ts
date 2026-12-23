/** Ngưỡng cảnh báo vắng, dùng chung cho cron attendance-scan và GET /attendance/alerts. */

/** Tỉ lệ vắng (%) từ mức này trở lên là cần gọi phụ huynh. */
export const ABSENT_RATE_ALERT_PERCENT = 20;

/** Số buổi vắng tối thiểu để xét theo tỉ lệ (tránh 1/1 buổi = 100%). */
export const MIN_ABSENCES_FOR_RATE_ALERT = 2;

/** Số buổi vắng liên tiếp (bỏ qua buổi có phép) để cảnh báo. */
export const CONSECUTIVE_ABSENT_ALERT = 3;

/** Cửa sổ xét cảnh báo và mặc định của tỉ lệ theo lớp (ngày). */
export const ALERT_WINDOW_DAYS = 30;

/** Số dòng cảnh báo trả về: mặc định / tối đa (ngoài khoảng thì kẹp lại). */
export const ALERTS_DEFAULT_LIMIT = 50;
export const ALERTS_MAX_LIMIT = 200;

/** Số thập phân kiểu Việt Nam, dấu phẩy: 13.5 → "13,5". Dùng thay cho toFixed ở mọi chỗ hiện số. */

/** Tối đa một chữ số lẻ, bỏ số 0 thừa: 8.3 → "8,3", 8 → "8". */
export const decimal = (value: number) =>
  value.toLocaleString("vi-VN", { maximumFractionDigits: 1 });

/** Luôn đủ một chữ số lẻ, cho cột số cần thẳng hàng: 4 → "4,0". */
export const decimalFixed = (value: number) =>
  value.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Số tiền trong thông báo, vd "500.000đ". */
export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount || 0))}đ`;
}

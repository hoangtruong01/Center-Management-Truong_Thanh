/**
 * Kiểm form "Đổi mật khẩu" (người dùng tự đổi) trước khi gửi POST /auth/change-password.
 * Chỉ kiểm phần chắc chắn ở máy; mật khẩu phổ biến / giống email, SĐT / sai mật khẩu
 * hiện tại do BE kiểm và trả câu báo.
 */

/** Khớp PASSWORD_MIN_LENGTH / PASSWORD_MAX_LENGTH ở BE (common/security/password-policy.ts). */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export interface ChangePasswordForm {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/** Câu lỗi đầu tiên, hoặc null nếu form hợp lệ. Không trim: khoảng trắng là một phần mật khẩu. */
export function validateChangePasswordForm(form: ChangePasswordForm): string | null {
  const { currentPassword, newPassword, confirmPassword } = form;
  if (!currentPassword) return "Vui lòng nhập mật khẩu hiện tại";
  if (!newPassword) return "Vui lòng nhập mật khẩu mới";
  if (newPassword.length < PASSWORD_MIN_LENGTH) {
    return `Mật khẩu mới phải có ít nhất ${PASSWORD_MIN_LENGTH} ký tự`;
  }
  if (newPassword.length > PASSWORD_MAX_LENGTH) {
    return `Mật khẩu mới tối đa ${PASSWORD_MAX_LENGTH} ký tự`;
  }
  if (newPassword !== confirmPassword) return "Mật khẩu xác nhận không khớp";
  if (newPassword === currentPassword) {
    return "Mật khẩu mới phải khác mật khẩu hiện tại";
  }
  return null;
}

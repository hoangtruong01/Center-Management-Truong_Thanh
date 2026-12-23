import { SetMetadata } from '@nestjs/common';

export const ANY_ROLE_KEY = 'anyRole';

/**
 * Đánh dấu route CỐ Ý mở cho mọi người đã đăng nhập (không giới hạn vai trò).
 * Route sau JwtAuthGuard nên có @Roles(...) hoặc @AnyRole(), để rõ ý định và để
 * test liệt kê route phát hiện route bị quên phân quyền (lỗi kiểu G4b-1).
 * Quyền theo dữ liệu (ai xem được bản ghi nào) vẫn phải kiểm bằng AccessPolicyService.
 */
export const AnyRole = () => SetMetadata(ANY_ROLE_KEY, true);

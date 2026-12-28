"use client";

import { useEffect, useSyncExternalStore } from "react";
import ChangePasswordModal from "@/components/pages/change-password-modal";
import { MUST_CHANGE_PASSWORD_EVENT } from "@/lib/api";
import { useAuthStore } from "@/lib/stores/auth-store";

/**
 * Hộp đổi mật khẩu bắt buộc, gắn ở layout gốc nên có mặt trên MỌI trang (kể cả /admin/...)
 * và cho MỌI vai trò, kể cả quản trị viên tạo bằng `seed:admin`.
 *
 * Mở khi:
 * - đăng nhập trả về mustChangePassword = true, hoặc
 * - bất kỳ API nào trả 403 { code: "MUST_CHANGE_PASSWORD" } (sự kiện từ lib/api.ts).
 *
 * Đổi xong thì tải lại trang để các dữ liệu đã bị chặn trước đó được nạp lại.
 */
export default function MustChangePasswordGate() {
  const { isAuthenticated, mustChangePassword, requireChangePassword, signOut } =
    useAuthStore();
  // false khi render phía server, true trên trình duyệt: tránh lệch HTML khi hydrate.
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    const onMustChange = () => requireChangePassword();
    window.addEventListener(MUST_CHANGE_PASSWORD_EVENT, onMustChange);
    return () =>
      window.removeEventListener(MUST_CHANGE_PASSWORD_EVENT, onMustChange);
  }, [requireChangePassword]);

  if (!isClient || !isAuthenticated || !mustChangePassword) return null;

  return (
    <ChangePasswordModal
      isOpen
      onSuccess={() => window.location.reload()}
      onLogout={() => {
        signOut();
        window.location.href = "/";
      }}
    />
  );
}

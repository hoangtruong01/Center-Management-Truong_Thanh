"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import LoginPage from "@/components/pages/login-page";
import PageLoading from "@/components/shell/page-loading";
import { toDashboardUser, type DashboardUser } from "@/lib/dashboard-user";
import type { NavRole } from "@/lib/navigation";
import { useAuthStore } from "@/lib/stores/auth-store";

interface RoleGateProps {
  role: NavRole;
  children: (user: DashboardUser, logout: () => Promise<void>) => React.ReactNode;
}

/**
 * Chỉ cho đúng vai trò vào. Chưa đăng nhập thì hiện form đăng nhập ngay tại đường dẫn đang mở,
 * đăng nhập xong vào thẳng màn đó; sai vai trò thì về trang của mình.
 *
 * Token nằm trong localStorage (zustand persist), không phải cookie, nên middleware phía
 * server không đọc được: kiểm tra ở client. Đây chỉ là lớp giao diện; quyền thật vẫn do
 * backend kiểm (@Roles), gọi API không đúng quyền sẽ nhận 403.
 */
export default function RoleGate({ role, children }: RoleGateProps) {
  const router = useRouter();
  const { user, isAuthenticated, isLoading, signOut } = useAuthStore();
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const signedIn = isAuthenticated ? user : null;
  const isOtherRole = !!signedIn && signedIn.role !== role;
  // Giữ nguyên một đối tượng khi tài khoản không đổi: các màn tải lại dữ liệu mỗi khi `user` đổi.
  const dashboardUser = useMemo(() => (signedIn ? toDashboardUser(signedIn) : null), [signedIn]);

  useEffect(() => {
    if (isClient && isOtherRole) router.replace("/");
  }, [isClient, isOtherRole, router]);

  if (!isClient || (isLoading && !signedIn) || isOtherRole) {
    return <PageLoading />;
  }
  if (!dashboardUser) return <LoginPage />;

  return children(dashboardUser, async () => {
    signOut();
    router.replace("/");
  });
}

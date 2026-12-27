"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import LoginPage from "@/components/pages/login-page";
import PageLoading from "@/components/shell/page-loading";
import { useAuthStore } from "@/lib/stores/auth-store";

/** Chưa đăng nhập thì hiện form; đăng nhập rồi thì sang trang của vai trò (/admin, /teacher...). */
export default function Home() {
  const router = useRouter();
  const { user, isAuthenticated } = useAuthStore();
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const home = isAuthenticated && user ? `/${user.role}` : null;

  useEffect(() => {
    if (isClient && home) router.replace(home);
  }, [isClient, home, router]);

  // Hộp đổi mật khẩu bắt buộc (mọi vai trò) do MustChangePasswordGate ở app/layout.tsx hiển thị.
  // Không thay form bằng màn chờ lúc đang đăng nhập: sai mật khẩu thì mất vai trò, email và câu báo.
  return !isClient || home ? <PageLoading /> : <LoginPage />;
}

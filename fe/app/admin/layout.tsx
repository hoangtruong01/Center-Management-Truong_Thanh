"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuthStore } from "@/lib/stores/auth-store";

/**
 * Chặn mọi trang /admin/* cho người không phải quản trị viên.
 *
 * Token nằm trong localStorage (zustand persist), không phải cookie, nên middleware phía
 * server không đọc được: kiểm tra ở client. Đây chỉ là lớp giao diện; quyền thật vẫn do
 * backend kiểm (@Roles(Admin)), người không phải admin gọi API sẽ nhận 403.
 */
export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { user, isAuthenticated } = useAuthStore();
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const isAdmin = isAuthenticated && user?.role === "admin";

  useEffect(() => {
    if (isClient && !isAdmin) router.replace("/");
  }, [isClient, isAdmin, router]);

  if (!isClient || !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }
  return <>{children}</>;
}

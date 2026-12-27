"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import LoginPage from "@/components/pages/login-page";
import StudentDashboard from "@/components/dashboards/student-dashboard";
import TeacherDashboard from "@/components/dashboards/teacher-dashboard";
import ParentDashboard from "@/components/dashboards/parent-dashboard";
import { toDashboardUser } from "@/lib/dashboard-user";
import { NAV } from "@/lib/navigation";
import { useAuthStore } from "@/lib/stores/auth-store";

export default function Home() {
  const { user, isAuthenticated, logout, isLoading } = useAuthStore();
  const [isHydrated, setIsHydrated] = useState(false);
  const router = useRouter();
  /** Vai trò có đường dẫn riêng thì sang trang của mình. */
  const home = isAuthenticated && user && user.role in NAV ? `/${user.role}` : null;

  // Wait for client-side mounting
  useEffect(() => {
    setIsHydrated(true);
  }, []);

  useEffect(() => {
    if (isHydrated && home) router.replace(home);
  }, [isHydrated, home, router]);

  // Hộp đổi mật khẩu bắt buộc (mọi vai trò, kể cả admin) do MustChangePasswordGate
  // ở app/layout.tsx hiển thị.

  const handleLogout = async () => {
    await logout();
  };

  // Show loading while hydrating
  if (!isHydrated || isLoading || home) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-linear-to-br from-[#89CFF0]/30 to-white">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600">Đang tải...</p>
        </div>
      </div>
    );
  }

  // Show login page if not authenticated
  if (!isAuthenticated || !user) {
    return <LoginPage />;
  }

  const currentUser = toDashboardUser(user);

  return (
    <div>
      {user.role === "student" && (
        <StudentDashboard user={currentUser} onLogout={handleLogout} />
      )}
      {user.role === "teacher" && (
        <TeacherDashboard user={currentUser} onLogout={handleLogout} />
      )}
      {user.role === "parent" && (
        <ParentDashboard user={currentUser} onLogout={handleLogout} />
      )}
    </div>
  );
}

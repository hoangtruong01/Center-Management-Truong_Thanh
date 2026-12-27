"use client";

import AdminDashboard from "@/components/dashboards/admin-dashboard";
import RoleGate from "@/components/shell/role-gate";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RoleGate role="admin">
      {(user, logout) => (
        <AdminDashboard user={user} onLogout={logout}>
          {children}
        </AdminDashboard>
      )}
    </RoleGate>
  );
}

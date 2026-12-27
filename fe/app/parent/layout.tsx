"use client";

import ParentDashboard from "@/components/dashboards/parent-dashboard";
import RoleGate from "@/components/shell/role-gate";

/** Trang của từng mục chỉ khai báo đường dẫn và tiêu đề, không có nội dung riêng. */
export default function ParentLayout() {
  return (
    <RoleGate role="parent">
      {(user, logout) => <ParentDashboard user={user} onLogout={logout} />}
    </RoleGate>
  );
}

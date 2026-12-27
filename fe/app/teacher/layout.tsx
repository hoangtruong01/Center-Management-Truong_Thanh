"use client";

import TeacherDashboard from "@/components/dashboards/teacher-dashboard";
import RoleGate from "@/components/shell/role-gate";

/** Trang của từng mục chỉ khai báo đường dẫn và tiêu đề, không có nội dung riêng. */
export default function TeacherLayout() {
  return (
    <RoleGate role="teacher">
      {(user, logout) => <TeacherDashboard user={user} onLogout={logout} />}
    </RoleGate>
  );
}

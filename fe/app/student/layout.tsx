"use client";

import StudentDashboard from "@/components/dashboards/student-dashboard";
import RoleGate from "@/components/shell/role-gate";

/** Trang của từng mục chỉ khai báo đường dẫn và tiêu đề, không có nội dung riêng. */
export default function StudentLayout() {
  return (
    <RoleGate role="student">
      {(user, logout) => <StudentDashboard user={user} onLogout={logout} />}
    </RoleGate>
  );
}

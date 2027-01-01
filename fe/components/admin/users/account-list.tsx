"use client";

import PagedList from "@/components/paged-list";
import { Button } from "@/components/ui/button";
import { usePagedList } from "@/lib/paging/use-paged-list";
import type { User } from "@/lib/stores/auth-store";
import { useUsersStore } from "@/lib/stores/users-store";

export type AccountRole = "student" | "parent" | "teacher";

export interface AccountFilter {
  role: AccountRole;
  q?: string;
  branchId?: string;
  hasScholarship?: string;
  scholarshipTypeId?: string;
}

interface AccountListProps {
  filter: AccountFilter;
  page: number;
  getBranchName: (id?: string) => string;
  onDetail: (user: User) => void;
  /** Không đặt cho tài khoản đang đăng nhập. */
  canResetPassword: (user: User) => boolean;
  onResetPassword: (user: User) => void;
}

/** Danh sách tài khoản của một vai trò, mới nhất trước. */
export default function AccountList({ filter, page, ...row }: AccountListProps) {
  const version = useUsersStore((s) => s.version);
  const list = usePagedList<User>("/users", { ...filter, page }, version);
  const { role, ...narrowing } = filter;

  return (
    <PagedList
      list={list}
      page={page}
      empty={Object.values(narrowing).some(Boolean) ? "Không tìm thấy tài khoản phù hợp" : "Chưa có dữ liệu"}
    >
      {(user) => <UserRow key={user._id} user={user} role={role} {...row} />}
    </PagedList>
  );
}

const ROLE_LOOK: Record<AccountRole, { icon: string; gradient: string; codeLabel: string }> = {
  student: { icon: "👨‍🎓", gradient: "from-blue-100 to-indigo-100", codeLabel: "MSHS" },
  parent: { icon: "👨‍👩‍👧", gradient: "from-emerald-100 to-green-100", codeLabel: "MSPH" },
  teacher: { icon: "👨‍🏫", gradient: "from-purple-100 to-violet-100", codeLabel: "MSGV" },
};

function UserRow({
  user,
  role,
  getBranchName,
  onDetail,
  canResetPassword,
  onResetPassword,
}: { user: User; role: AccountRole } & Omit<AccountListProps, "filter" | "page">) {
  const { icon, gradient, codeLabel } = ROLE_LOOK[role];

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border-2 border-gray-100 px-5 py-4 hover:border-blue-200 hover:shadow-md transition-all duration-300 bg-linear-to-r from-white to-gray-50">
      <div className="flex items-center gap-4">
        <div className={`w-12 h-12 shrink-0 rounded-full bg-linear-to-br ${gradient} flex items-center justify-center text-2xl`}>{icon}</div>
        <div className="min-w-0 text-sm">
          <p className="font-bold text-gray-900">{user.name}</p>
          <p className="text-xs text-gray-500 wrap-anywhere">{user.email}</p>
          <p className="text-xs text-gray-500">
            {user.phone || "—"} • {codeLabel}: {user.studentCode || user.teacherCode || user.parentCode || user._id.slice(-6)}
          </p>
          {role === "student" && user.hasScholarship && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-medium mt-1">
              Học bổng{user.scholarshipPercent ? ` ${user.scholarshipPercent}%` : ""}
            </span>
          )}
          <p className="text-[10px] text-blue-600 font-medium mt-1">🏢 {getBranchName(user.branchId)}</p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 sm:block sm:text-right">
        <p className="text-[10px] text-gray-500">{user.createdAt ? new Date(user.createdAt).toLocaleDateString("vi-VN") : ""}</p>
        <div className="flex justify-end gap-2 sm:mt-2">
          {canResetPassword(user) && (
            <Button variant="outline" size="sm" className="rounded-lg text-xs h-10 sm:h-8 whitespace-nowrap" onClick={() => onResetPassword(user)}>
              Cấp lại mật khẩu
            </Button>
          )}
          <Button variant="outline" size="sm" className="rounded-lg text-xs h-10 sm:h-8 whitespace-nowrap" onClick={() => onDetail(user)}>
            Chi tiết
          </Button>
        </div>
      </div>
    </div>
  );
}

"use client";

import { Building2, GraduationCap, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { Tag } from "@/components/overview/overview-ui";
import PagedList from "@/components/paged-list";
import { Button } from "@/components/ui/button";
import { IconTile, InlineIcon, type IconTone } from "@/components/ui/icon";
import { LEARNING_LOOK } from "@/lib/learning/text";
import { usePagedList } from "@/lib/paging/use-paged-list";
import type { User } from "@/lib/stores/auth-store";
import { useUsersStore } from "@/lib/stores/users-store";
import { formatDate } from "@/lib/date";

export type AccountRole = "student" | "parent" | "teacher";

export interface AccountFilter {
  role: AccountRole;
  q?: string;
  branchId?: string;
  hasScholarship?: string;
  scholarshipTypeId?: string;
  learningStatus?: string;
}

interface AccountListProps {
  filter: AccountFilter;
  page: number;
  /** Máy chủ bản mới có trạng thái học của học sinh. */
  showLearning: boolean;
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

const ROLE_LOOK: Record<AccountRole, { icon: LucideIcon; tone: IconTone; codeLabel: string }> = {
  student: { icon: GraduationCap, tone: "blue", codeLabel: "MSHS" },
  parent: { icon: UsersRound, tone: "green", codeLabel: "MSPH" },
  teacher: { icon: UserRound, tone: "violet", codeLabel: "MSGV" },
};

function UserRow({
  user,
  role,
  showLearning,
  getBranchName,
  onDetail,
  canResetPassword,
  onResetPassword,
}: { user: User; role: AccountRole } & Omit<AccountListProps, "filter" | "page">) {
  const { icon, tone, codeLabel } = ROLE_LOOK[role];
  const learning = LEARNING_LOOK[user.learningStatus ?? "active"];

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-gray-200 px-4 py-3">
      <div className="flex items-start gap-3">
        <IconTile icon={icon} tone={tone} />
        <div className="min-w-0 text-sm">
          <p className="font-bold text-gray-900">{user.name}</p>
          <p className="text-[13px] text-gray-600 wrap-anywhere">{user.email}</p>
          <p className="text-[13px] text-gray-600">
            {user.phone || "—"} • {codeLabel}: {user.studentCode || user.teacherCode || user.parentCode || user._id.slice(-6)}
          </p>
          {role === "student" && (showLearning || user.hasScholarship) && (
            <p className="mt-1 flex flex-wrap items-center gap-1.5">
              {showLearning && <Tag tone={learning.tone}>{learning.label}</Tag>}
              {user.hasScholarship && (
                <Tag tone="amber">Học bổng{user.scholarshipPercent ? ` ${user.scholarshipPercent}%` : ""}</Tag>
              )}
              {showLearning && user.learningStatus === "paused" && user.expectedReturnAt && (
                <span className="text-[13px] text-gray-600">hẹn quay lại {formatDate(user.expectedReturnAt)}</span>
              )}
            </p>
          )}
          <p className="mt-1 text-[13px] text-gray-600">
            <InlineIcon icon={Building2} />
            {getBranchName(user.branchId)}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 sm:block sm:text-right">
        <p className="text-xs text-gray-600">{user.createdAt ? formatDate(user.createdAt) : ""}</p>
        <div className="flex justify-end gap-2 sm:mt-2">
          {canResetPassword(user) && (
            <Button variant="outline" size="sm" className="h-10 whitespace-nowrap sm:h-9" onClick={() => onResetPassword(user)}>
              Cấp lại mật khẩu
            </Button>
          )}
          <Button variant="outline" size="sm" className="h-10 whitespace-nowrap sm:h-9" onClick={() => onDetail(user)}>
            Chi tiết
          </Button>
        </div>
      </div>
    </div>
  );
}

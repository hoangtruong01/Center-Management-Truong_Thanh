"use client";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import api from "@/lib/api";
import AccountList, { type AccountFilter, type AccountRole } from "@/components/admin/users/account-list";
import { errorText, isJustReset } from "@/lib/approvals/requests";
import {
  isRecordId,
  MAX_SEARCH,
  setUrlFilter,
  useUrlFilter,
  useUrlPage,
  useUrlSearch,
} from "@/lib/paging/url-query";
import { usePagedList } from "@/lib/paging/use-paged-list";
import { useAuthStore, type User } from "@/lib/stores/auth-store";
import { useUsersStore, type ScholarshipType } from "@/lib/stores/users-store";
import TempPasswordNotice from "@/components/pages/temp-password-notice";

/** Trường tối thiểu để cấp lại mật khẩu cho 1 tài khoản. */
type ResettableUser = { _id?: string; name?: string; email?: string };

interface UsersTabProps {
  branches: Array<{ _id: string; name: string }>;
  getBranchName: (id?: string) => string;
  setShowImportModal: (show: boolean) => void;
  setShowModal: (modal: { title: string; fields: string[] }) => void;
  setSelectedUserDetail: (user: User) => void;
}

const ACCOUNT_TABS: Array<{ role: AccountRole; icon: string; label: string }> = [
  { role: "student", icon: "👨‍🎓", label: "Học sinh" },
  { role: "parent", icon: "👨‍👩‍👧", label: "Phụ huynh" },
  { role: "teacher", icon: "👨‍🏫", label: "Giáo viên" },
];

const ADD_FORMS: Record<AccountRole, { title: string; fields: string[] }> = {
  student: {
    title: "Thêm học sinh",
    fields: ["Họ và tên", "Email", "Số điện thoại", "Tên phụ huynh", "SĐT phụ huynh"],
  },
  parent: {
    title: "Thêm phụ huynh",
    fields: ["Họ và tên", "Email", "Số điện thoại", "Email con (học sinh)"],
  },
  teacher: {
    title: "Thêm giáo viên",
    fields: ["Họ và tên", "Email", "Số điện thoại", "Môn dạy"],
  },
};

const isRole = (value: string): value is AccountRole => ACCOUNT_TABS.some((tab) => tab.role === value);
const isYesNo = (value: string): value is "true" | "false" => value === "true" || value === "false";
const isScholarshipType = (value: string): value is ScholarshipType =>
  ["teacher_child", "poor_family", "orphan"].includes(value);

/** Tổng số tài khoản của một vai trò với bộ lọc đang chọn. */
function useAccountTotal(filter: AccountFilter): number | undefined {
  const version = useUsersStore((s) => s.version);
  return usePagedList<User>("/users", { ...filter, page: 1, limit: 1 }, version).data?.total;
}

export default function UsersTab({
  branches,
  getBranchName,
  setShowImportModal,
  setShowModal,
  setSelectedUserDetail,
}: UsersTabProps) {
  const { q, text: searchText, setText: setSearchText } = useUrlSearch();
  const page = useUrlPage();
  const branchId = useUrlFilter("branchId", isRecordId);
  const role = useUrlFilter("role", isRole) || "student";
  const hasScholarship = useUrlFilter("hasScholarship", isYesNo);
  const scholarshipType = useUrlFilter("scholarshipType", isScholarshipType);
  const filters: Record<AccountRole, AccountFilter> = {
    student: { role: "student", q, branchId, hasScholarship, scholarshipType },
    parent: { role: "parent", q, branchId },
    teacher: { role: "teacher", q, branchId },
  };
  const totals: Record<AccountRole, number | undefined> = {
    student: useAccountTotal(filters.student),
    parent: useAccountTotal(filters.parent),
    teacher: useAccountTotal(filters.teacher),
  };

  // SEC-03 (3.1): admin cấp lại mật khẩu tạm cho 1 tài khoản (không áp cho chính mình).
  const currentUserId = useAuthStore((s) => s.user?._id);
  const [resetTarget, setResetTarget] = useState<ResettableUser | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  /** Quản trị viên khác vừa cấp mật khẩu: bấm lần nữa thì vẫn cấp lại. */
  const [justReset, setJustReset] = useState(false);
  const [resetResult, setResetResult] = useState<{ name?: string; email?: string; password: string } | null>(null);

  const canResetPassword = (user: User) => user._id !== currentUserId;

  const openReset = (user: ResettableUser) => {
    setResetError(null);
    setJustReset(false);
    setResetTarget(user);
  };

  const closeReset = () => {
    if (resetting) return;
    setResetTarget(null);
    setResetError(null);
  };

  const confirmReset = async () => {
    if (!resetTarget) return;
    setResetting(true);
    setResetError(null);
    try {
      const res = await api.post(
        `/users/${resetTarget._id}/reset-password`,
        justReset ? { force: true } : {},
      );
      setResetResult({ name: resetTarget.name, email: resetTarget.email, password: res.data.tempPassword });
      setResetTarget(null);
    } catch (err) {
      setJustReset(isJustReset(err));
      setResetError(errorText(err, "Không cấp lại được mật khẩu. Vui lòng thử lại"));
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="mt-6">
      <Card className="p-6 space-y-5 bg-white border-0 shadow-lg">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-gray-600">🏢 Cơ sở:</span>
            <select
              aria-label="Lọc theo cơ sở"
              value={branchId}
              onChange={(e) => setUrlFilter({ branchId: e.target.value })}
              className="nice-select rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-medium shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-w-45"
            >
              <option value="">Tất cả cơ sở</option>
              {branches.map((branch) => (
                <option key={branch._id} value={branch._id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </div>

          {/* Thanh tìm kiếm */}
          <div className="w-full sm:w-auto text-sm">
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">🔍</span>
              <Input
                type="text"
                placeholder="Tìm kiếm theo tên, email, SĐT..."
                aria-label="Tìm kiếm theo tên, email, số điện thoại, mã số"
                maxLength={MAX_SEARCH}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                className="pl-9 pr-8 w-full sm:w-70 rounded-xl border-gray-200 focus:ring-2 focus:ring-blue-500"
              />
              {searchText && (
                <button
                  aria-label="Xóa ô tìm kiếm"
                  onClick={() => setSearchText("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-600"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          <div className="flex gap-2">
            <Button
              variant="outline"
              className="rounded-xl border-green-600 text-green-700 hover:bg-green-50"
              onClick={() => setShowImportModal(true)}
            >
              📤 Import
            </Button>
            <Button
              className="bg-linear-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl shadow-lg shadow-blue-200"
              onClick={() => setShowModal(ADD_FORMS[role])}
            >
              ➕ Thêm mới
            </Button>
          </div>
        </div>

        {/* Account Type Tabs */}
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-gray-100 p-1">
          {ACCOUNT_TABS.map((tab) => (
            <button
              key={tab.role}
              aria-pressed={role === tab.role}
              onClick={() => setUrlFilter({ role: tab.role, hasScholarship: "", scholarshipType: "" })}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors ${
                role === tab.role ? "bg-white text-blue-700 shadow-sm" : "text-gray-600 hover:bg-white/50"
              }`}
            >
              <span aria-hidden>{tab.icon}</span>
              <span>
                {tab.label}
                {totals[tab.role] !== undefined && ` (${totals[tab.role]?.toLocaleString("vi-VN")})`}
              </span>
            </button>
          ))}
        </div>

        {role === "student" && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-gray-700">🎓 Học bổng:</span>
              <select
                aria-label="Lọc theo học bổng"
                value={hasScholarship}
                onChange={(e) =>
                  setUrlFilter({
                    hasScholarship: e.target.value,
                    ...(e.target.value === "false" && { scholarshipType: "" }),
                  })
                }
                className="nice-select rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Tất cả</option>
                <option value="true">Có học bổng</option>
                <option value="false">Không học bổng</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-gray-700">Loại:</span>
              <select
                aria-label="Lọc theo loại học bổng"
                value={scholarshipType}
                onChange={(e) => setUrlFilter({ scholarshipType: e.target.value })}
                disabled={hasScholarship === "false"}
                className="nice-select rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">Tất cả loại</option>
                <option value="teacher_child">Con giáo viên</option>
                <option value="poor_family">Hộ nghèo</option>
                <option value="orphan">Con mồ côi</option>
              </select>
            </div>
            {(hasScholarship || scholarshipType) && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setUrlFilter({ hasScholarship: "", scholarshipType: "" })}
                className="rounded-lg"
              >
                Xóa lọc
              </Button>
            )}
          </div>
        )}

        <AccountList
          key={role}
          filter={filters[role]}
          page={page}
          getBranchName={getBranchName}
          onDetail={setSelectedUserDetail}
          canResetPassword={canResetPassword}
          onResetPassword={openReset}
        />
      </Card>

      {resetTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={closeReset}>
          <Card className="w-full max-w-md p-6 space-y-4" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="reset-password-title">
            <h2 id="reset-password-title" className="text-xl font-bold text-gray-900">
              Cấp lại mật khẩu
            </h2>
            <p className="text-sm text-gray-700">
              Cấp mật khẩu tạm mới cho <span className="font-semibold">{resetTarget.name || resetTarget.email}</span>? Mật khẩu hiện tại sẽ hết dùng được.
            </p>
            {resetError && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{resetError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={closeReset} disabled={resetting}>
                Huỷ
              </Button>
              <Button type="button" className="bg-blue-600 hover:bg-blue-700" onClick={confirmReset} disabled={resetting}>
                {resetting ? "Đang cấp..." : justReset ? "Vẫn cấp lại" : "Cấp lại"}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {resetResult && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <Card className="w-full max-w-md p-6">
            <TempPasswordNotice
              title="Đã cấp lại mật khẩu"
              name={resetResult.name}
              email={resetResult.email}
              password={resetResult.password}
              onDone={() => setResetResult(null)}
            />
          </Card>
        </div>
      )}
    </div>
  );
}

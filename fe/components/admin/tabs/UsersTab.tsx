"use client";
import { useState } from "react";
import { FileUp, GraduationCap, Plus, UserRound, UsersRound, type LucideIcon } from "lucide-react";
import { BranchFilter, SearchBox } from "@/components/admin/filters";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import api from "@/lib/api";
import AccountList, { type AccountFilter, type AccountRole } from "@/components/admin/users/account-list";
import LearningFilter, { type LearningCounts } from "@/components/admin/learning/learning-filter";
import ScholarshipFilter from "@/components/admin/users/scholarship-filter";
import { errorText, isJustReset } from "@/lib/approvals/requests";
import { isLearningStatus } from "@/lib/learning/text";
import {
  isRecordId,
  setUrlFilter,
  useUrlFilter,
  useUrlPage,
  useUrlSearch,
} from "@/lib/paging/url-query";
import { usePagedList, type Page } from "@/lib/paging/use-paged-list";
import { useAuthStore, type User } from "@/lib/stores/auth-store";
import { useUsersStore } from "@/lib/stores/users-store";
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

const ACCOUNT_TABS: Array<{ role: AccountRole; icon: LucideIcon; label: string }> = [
  { role: "student", icon: GraduationCap, label: "Học sinh" },
  { role: "parent", icon: UsersRound, label: "Phụ huynh" },
  { role: "teacher", icon: UserRound, label: "Giáo viên" },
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

/** Tổng số tài khoản của một vai trò với bộ lọc đang chọn; học sinh có thêm số em theo trạng thái học. */
function useAccountTotal(filter: AccountFilter) {
  const version = useUsersStore((s) => s.version);
  const page: (Page<User> & { learningStatusCounts?: LearningCounts }) | null = usePagedList<User>(
    "/users",
    { ...filter, page: 1, limit: 1 },
    version,
  ).data;
  return page;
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
  const scholarshipTypeId = useUrlFilter("scholarshipTypeId", isRecordId);
  const learningStatus = useUrlFilter("learningStatus", isLearningStatus);
  const filters: Record<AccountRole, AccountFilter> = {
    student: { role: "student", q, branchId, hasScholarship, scholarshipTypeId },
    parent: { role: "parent", q, branchId },
    teacher: { role: "teacher", q, branchId },
  };
  // Không lọc thì không gửi trường này: máy chủ cũ từ chối cả khi để trống.
  const studentList = { ...filters.student, learningStatus: learningStatus || undefined };
  // Không kèm trạng thái học: số ở từng nút lọc không đổi khi bấm qua lại.
  const students = useAccountTotal(filters.student);
  const learningCounts = students?.learningStatusCounts;
  const totals: Record<AccountRole, number | undefined> = {
    student: students?.total,
    parent: useAccountTotal(filters.parent)?.total,
    teacher: useAccountTotal(filters.teacher)?.total,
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
      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <BranchFilter
            branches={branches}
            value={branchId}
            onChange={(id) => setUrlFilter({ branchId: id })}
          />
          <SearchBox
            label="Tìm kiếm theo tên, email, số điện thoại, mã số"
            placeholder="Tìm kiếm theo tên, email, SĐT..."
            value={searchText}
            onChange={setSearchText}
            className="sm:max-w-80"
          />
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="min-h-10"
              onClick={() => setShowImportModal(true)}
            >
              <FileUp className="h-4 w-4" aria-hidden /> Nhập từ Excel
            </Button>
            <Button
              className="min-h-10"
              onClick={() => setShowModal(ADD_FORMS[role])}
            >
              <Plus className="h-4 w-4" aria-hidden /> Thêm mới
            </Button>
          </div>
        </div>

        {/* Account Type Tabs */}
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-gray-100 p-1">
          {ACCOUNT_TABS.map((tab) => (
            <button
              key={tab.role}
              aria-pressed={role === tab.role}
              onClick={() => setUrlFilter({ role: tab.role, hasScholarship: "", scholarshipTypeId: "", learningStatus: "" })}
              className={`flex min-h-10 flex-col items-center justify-center gap-x-2 sm:flex-row rounded-lg px-2 py-2 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                role === tab.role ? "bg-white text-blue-700 shadow-sm" : "text-gray-700 hover:bg-white"
              }`}
            >
              <Icon icon={tab.icon} />
              <span>
                {tab.label}
                {totals[tab.role] !== undefined && ` (${totals[tab.role]?.toLocaleString("vi-VN")})`}
              </span>
            </button>
          ))}
        </div>

        {role === "student" && learningCounts && <LearningFilter value={learningStatus} counts={learningCounts} />}
        {role === "student" && <ScholarshipFilter hasScholarship={hasScholarship} typeId={scholarshipTypeId} />}

        <AccountList
          key={role}
          filter={role === "student" ? studentList : filters[role]}
          showLearning={!!learningCounts}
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
                Hủy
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

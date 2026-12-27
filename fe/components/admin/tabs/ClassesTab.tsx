"use client";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import PagedList from "@/components/paged-list";
import ExportGradesDialog from "@/components/reports/export-grades-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  isRecordId,
  MAX_SEARCH,
  setUrlFilter,
  useUrlFilter,
  useUrlPage,
  useUrlSearch,
} from "@/lib/paging/url-query";
import { usePagedList } from "@/lib/paging/use-paged-list";
import { useClassesStore, type ClassListItem } from "@/lib/stores/classes-store";

interface ClassesTabProps {
  branches: Array<{ _id: string; name: string }>;
  onImport: () => void;
  onAdd: () => void;
  onEdit: (course: ClassListItem) => void;
  /** Tải lớp rồi mở hộp chi tiết hoặc hộp học sinh; xong khi hộp đã mở. */
  onOpen: (classId: string, modal: "detail" | "students") => Promise<void>;
}

export default function ClassesTab({
  branches,
  onImport,
  onAdd,
  onEdit,
  onOpen,
}: ClassesTabProps) {
  const [exportGradesClass, setExportGradesClass] = useState<{ _id: string; name: string } | null>(
    null,
  );
  const { q, text: searchText, setText: setSearchText } = useUrlSearch();
  const branchId = useUrlFilter("branchId", isRecordId);
  const page = useUrlPage();
  const version = useClassesStore((s) => s.version);
  const list = usePagedList<ClassListItem>("/classes", { q, branchId, page }, version);

  return (
    <div className="mt-6">
      <Card className="p-6 space-y-5 bg-white border-0 shadow-lg">
        <div className="flex justify-end">
          <div className="flex gap-2">
            <Button
              onClick={onImport}
              className="bg-linear-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 rounded-xl shadow-lg shadow-green-200"
            >
              📥 Import học sinh
            </Button>
            <Button
              onClick={onAdd}
              className="bg-linear-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl shadow-lg shadow-blue-200"
            >
              ➕ Thêm khóa học
            </Button>
          </div>
        </div>

        {/* Branch Filter & Search Bar */}
        <div className="flex flex-wrap gap-3 items-center">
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
          <div className="relative flex-1 min-w-50">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">🔍</span>
            <Input
              type="text"
              placeholder="Tìm kiếm khóa học..."
              aria-label="Tìm kiếm theo tên lớp, môn, giáo viên, cơ sở"
              maxLength={MAX_SEARCH}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="pl-9 pr-8 w-full rounded-xl border-gray-200"
            />
          </div>
        </div>

        <PagedList
          list={list}
          page={page}
          empty={
            <>
              <p className="text-lg mb-2">📚</p>
              <p>Không tìm thấy khóa học nào</p>
            </>
          }
        >
          {(course) => (
            <ClassRow
              key={course._id}
              course={course}
              onOpen={(modal) => onOpen(course._id, modal)}
              onEdit={() => onEdit(course)}
              onExportGrades={() =>
                setExportGradesClass({ _id: course._id, name: course.name ?? "Lớp" })
              }
            />
          )}
        </PagedList>
      </Card>

      {exportGradesClass && (
        <ExportGradesDialog
          classes={[exportGradesClass]}
          onClose={() => setExportGradesClass(null)}
        />
      )}
    </div>
  );
}

/** Tên giáo viên, cơ sở mà BE đã điền sẵn; trống khi bản ghi đó không còn. */
const nameOf = (ref: string | { name: string } | null) =>
  typeof ref === "object" ? ref?.name : undefined;

function ClassRow({
  course,
  onOpen,
  onEdit,
  onExportGrades,
}: {
  course: ClassListItem;
  onOpen: (modal: "detail" | "students") => Promise<void>;
  onEdit: () => void;
  onExportGrades: () => void;
}) {
  const [isOpening, setIsOpening] = useState(false);
  const branchName = nameOf(course.branchId);
  const open = (modal: "detail" | "students") => {
    if (isOpening) return;
    setIsOpening(true);
    void onOpen(modal).finally(() => setIsOpening(false));
  };
  const courseEndDate = course.endDate ? new Date(course.endDate) : null;
  if (courseEndDate) courseEndDate.setHours(23, 59, 59, 999);
  const isExpired = course.status === "completed" || (!!courseEndDate && courseEndDate < new Date());
  const displayStatus = isExpired ? "completed" : course.status;

  return (
    <div
      className="flex flex-col sm:flex-row sm:items-center justify-between rounded-2xl border-2 border-gray-100 px-5 py-4 bg-linear-to-r from-white to-gray-50 hover:border-blue-200 hover:shadow-md transition-all duration-300 cursor-pointer"
      onClick={() => open("detail")}
    >
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-linear-to-br from-blue-500 to-indigo-500 flex items-center justify-center text-white text-xl shadow-md">📖</div>
        <div className="text-sm">
          <p className="font-bold text-gray-900">{course.name}</p>
          <p className="text-xs text-gray-500 font-medium">GV: {nameOf(course.teacherId) || "—"}</p>
          {branchName && <p className="text-[10px] text-blue-600">Chi nhánh: {branchName}</p>}
        </div>
      </div>
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 mt-3 sm:mt-0 text-sm whitespace-nowrap">
        <div className="text-center">
          <p className="text-[10px] text-gray-500">Học sinh</p>
          <p className="font-bold text-gray-900">
            {course.studentCount}/{course.maxStudents || 30}
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-[10px] font-semibold ${
            displayStatus === "active" ? "bg-emerald-100 text-emerald-700" : displayStatus === "completed" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
          }`}
        >
          {displayStatus === "active" ? "Đang mở" : displayStatus === "completed" ? "Đã kết thúc" : "Tạm dừng"}
        </span>
        <div className="flex gap-2 sm:gap-4">
          <Button
            variant="outline"
            size="sm"
            className="rounded-xl text-blue-600 border-blue-200 h-10 sm:h-8 text-xs"
            disabled={isOpening}
            onClick={(e) => {
              e.stopPropagation();
              open("students");
            }}
          >
            Học sinh
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-xl text-emerald-700 border-emerald-200 h-10 sm:h-8 text-xs"
            onClick={(e) => {
              e.stopPropagation();
              onExportGrades();
            }}
          >
            Xuất bảng điểm
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-xl h-10 sm:h-8 text-xs"
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
          >
            Sửa
          </Button>
        </div>
      </div>
    </div>
  );
}

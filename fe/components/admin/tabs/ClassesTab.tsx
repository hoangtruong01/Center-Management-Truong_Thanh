"use client";
import { useState } from "react";
import { FileUp, Plus } from "lucide-react";
import { BranchFilter, SearchBox } from "@/components/admin/filters";
import { Tag } from "@/components/overview/overview-ui";
import { Card } from "@/components/ui/card";
import PagedList from "@/components/paged-list";
import ExportGradesDialog from "@/components/reports/export-grades-dialog";
import { Button } from "@/components/ui/button";
import { SubjectTile } from "@/components/ui/icon";
import type { TagTone } from "@/lib/overview/lessons";
import {
  isRecordId,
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
      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <BranchFilter
            branches={branches}
            value={branchId}
            onChange={(id) => setUrlFilter({ branchId: id })}
          />
          <SearchBox
            label="Tìm kiếm theo tên lớp, môn, giáo viên, cơ sở"
            placeholder="Tìm kiếm khóa học..."
            value={searchText}
            onChange={setSearchText}
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="min-h-10" onClick={onImport}>
              <FileUp className="h-4 w-4" aria-hidden /> Import học sinh
            </Button>
            <Button className="min-h-10" onClick={onAdd}>
              <Plus className="h-4 w-4" aria-hidden /> Thêm khóa học
            </Button>
          </div>
        </div>

        <PagedList
          list={list}
          page={page}
          empty="Không tìm thấy khóa học nào"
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

/** Trạng thái khác hai loại này thì ghi "Tạm dừng". */
const STATUS_LOOK: Record<string, { label: string; tone: TagTone } | undefined> = {
  active: { label: "Đang mở", tone: "green" },
  completed: { label: "Đã kết thúc", tone: "red" },
};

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
      className="flex cursor-pointer flex-col justify-between gap-3 rounded-2xl border border-gray-200 px-4 py-3 transition-colors hover:bg-gray-50 sm:flex-row sm:items-center"
      onClick={() => open("detail")}
    >
      <div className="flex min-w-0 items-center gap-3">
        <SubjectTile subject={course.subject || course.name} />
        <div className="min-w-0 text-sm">
          <p className="wrap-break-word font-bold text-gray-900">{course.name}</p>
          <p className="text-[13px] text-gray-600">GV: {nameOf(course.teacherId) || "—"}</p>
          {branchName && <p className="text-[13px] text-gray-600">Chi nhánh: {branchName}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 whitespace-nowrap text-sm sm:justify-end">
        <p>
          <span className="text-[13px] text-gray-600">Học sinh </span>
          <span className="font-bold tabular-nums text-gray-900">
            {course.studentCount}/{course.maxStudents || 30}
          </span>
        </p>
        <Tag tone={STATUS_LOOK[displayStatus]?.tone ?? "amber"}>
          {STATUS_LOOK[displayStatus]?.label ?? "Tạm dừng"}
        </Tag>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-10 sm:h-9"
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
            className="h-10 sm:h-9"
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
            className="h-10 sm:h-9"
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

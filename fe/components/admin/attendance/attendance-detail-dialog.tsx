"use client";

/** Điểm danh của một lớp trong một ngày: admin xem, sửa từng em và xem lịch sử sửa (ATT-02). */
import { useCallback, useEffect, useRef, useState } from "react";
import { Ban, Clock, FileSpreadsheet, History } from "lucide-react";
import AttendanceStudentRow from "@/components/admin/attendance/attendance-student-row";
import { Notice } from "@/components/attendance/notice";
import { LoadFailed, OverviewLoading } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchAdminSheet, fetchDayLessons, type AdminSheet } from "@/lib/attendance/admin-edit";
import { withLeaves } from "@/lib/leave/attendance";
import { useSheetLeaves } from "@/lib/leave/use-sheet-leaves";
import { logError } from "@/lib/log";
import { notify } from "@/lib/notify";
import { hasEnded, markingTime } from "@/lib/schedule/class-time";
import { cancelledSlotLabel } from "@/lib/schedule/cancelled-slots";
import type { Lesson } from "@/lib/schedule/week-schedule";
import { lessonKindText } from "@/lib/schedule/week-schedule";
import {
  fetchClassAttendanceSummary,
  type StudentAttendanceSummary,
} from "@/lib/services/attendance-insights";
import type { Class } from "@/lib/stores/classes-store";
import { cn } from "@/lib/utils";

interface AttendanceDetailDialogProps {
  classData: Class;
  /** "YYYY-MM-DD" */
  day: string;
  onClose: () => void;
  /** Đóng hộp này rồi mở hộp xuất Excel điểm danh của lớp. */
  onExport: () => void;
  /** Vừa sửa điểm danh: số vắng ở màn ngoài đã cũ. */
  onChanged: () => void;
}

const toDate = (day: string) => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
};

const isCancelled = (lesson: Lesson) => lesson.attendance === "cancelled";
const hasStarted = (date: Date, lesson: Lesson) => markingTime(date, lesson, 0) !== "early";

/** Buổi gần nhất đã bắt đầu; chưa có buổi nào bắt đầu thì buổi đầu tiên. */
const defaultLesson = (date: Date, lessons: Lesson[]) =>
  lessons.findLast((l) => !isCancelled(l) && hasStarted(date, l)) ??
  lessons.find((l) => !isCancelled(l)) ??
  lessons[0];

export default function AttendanceDetailDialog({
  classData,
  day,
  onClose,
  onExport,
  onChanged,
}: AttendanceDetailDialogProps) {
  const [date] = useState(() => toDate(day));
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pickedKey, setPickedKey] = useState("");
  /** Các em đang sửa dở. */
  const drafts = useRef(new Set<string>());
  const confirm = useConfirm();

  useEffect(() => {
    let ignore = false;
    fetchDayLessons(classData, date).then(
      (list) => {
        if (ignore) return;
        setLessons(list);
        setFailed(false);
      },
      (error: unknown) => {
        logError("Không tải được các buổi của lớp trong ngày:", error);
        if (!ignore) setFailed(true);
      },
    );
    return () => {
      ignore = true;
    };
  }, [classData, date, attempt]);

  const lesson = lessons?.find((l) => l.key === pickedKey) ?? (lessons && defaultLesson(date, lessons));

  const canLeave = async () =>
    drafts.current.size === 0 ||
    (await confirm({
      title: "Bỏ phần đang sửa?",
      description: "Trạng thái và lý do chưa lưu sẽ mất.",
      confirmLabel: "Bỏ, không lưu",
      danger: true,
    }));
  const close = async () => {
    if (await canLeave()) onClose();
  };
  const exportMonth = async () => {
    if (await canLeave()) onExport();
  };
  const pick = async (key: string) => {
    if (key === lesson?.key || !(await canLeave())) return;
    drafts.current.clear();
    setPickedKey(key);
  };
  const setDraft = useCallback((studentId: string, isOpen: boolean) => {
    if (isOpen) drafts.current.add(studentId);
    else drafts.current.delete(studentId);
  }, []);

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-3xl p-4 sm:p-6">
        <DialogHeader className="mb-4 space-y-0 pr-8 text-left">
          <DialogTitle className="text-xl font-bold text-gray-900">Chi tiết điểm danh</DialogTitle>
          <DialogDescription className="text-gray-600">
            {classData.name} -{" "}
            {date.toLocaleDateString("vi-VN", {
              weekday: "long",
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </DialogDescription>
          {lesson && (
            <DialogDescription className="text-gray-600">
              {lesson.startTime} - {lesson.endTime}
              {lesson.room && ` | Phòng: ${lesson.room}`}
              {lessonKindText(lesson) && ` | ${lessonKindText(lesson)}`}
            </DialogDescription>
          )}
        </DialogHeader>

        {lessons && lessons.length > 1 && (
          <div role="group" aria-label="Chọn buổi" className="mb-4 flex flex-wrap gap-2">
            {lessons.map((l) => (
              <button
                key={l.key}
                type="button"
                aria-pressed={l === lesson}
                onClick={() => pick(l.key)}
                className={cn(
                  "min-h-10 rounded-lg border px-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                  l === lesson
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50",
                )}
              >
                {l.startTime} - {l.endTime}
                {isCancelled(l) && " (nghỉ)"}
              </button>
            ))}
          </div>
        )}

        {failed ? (
          <LoadFailed
            onRetry={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Chưa tải được các buổi của lớp trong ngày này.
          </LoadFailed>
        ) : !lessons ? (
          <OverviewLoading>Đang tải điểm danh...</OverviewLoading>
        ) : !lesson ? (
          <p className="py-8 text-center text-sm text-gray-600">Lớp không có buổi học trong ngày này.</p>
        ) : isCancelled(lesson) ? (
          <Notice icon={Ban} tone="gray" title={cancelledSlotLabel(lesson.cancelReason)}>
            Buổi này không có điểm danh.
          </Notice>
        ) : (
          <LessonSheet
            key={lesson.key}
            classData={classData}
            lesson={lesson}
            date={date}
            onDraft={setDraft}
            onSaved={() => {
              onChanged();
              // Ô lịch vừa có buổi thật: lấy mã buổi để các lần sửa sau ghi đúng buổi đó.
              if (!lesson.sessionId) setAttempt((n) => n + 1);
            }}
          />
        )}

        <div className="mt-4 flex flex-wrap justify-end gap-3">
          <Button variant="outline" className="min-h-10" onClick={exportMonth}>
            <FileSpreadsheet className="h-4 w-4" aria-hidden /> Xuất tháng này
          </Button>
          <Button variant="outline" className="min-h-10" onClick={close}>
            Đóng
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LessonSheet({
  classData,
  lesson,
  date,
  onDraft,
  onSaved,
}: {
  classData: Class;
  lesson: Lesson;
  date: Date;
  onDraft: (studentId: string, isOpen: boolean) => void;
  onSaved: () => void;
}) {
  const [sheet, setSheet] = useState<AdminSheet | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [stats, setStats] = useState<ReadonlyMap<string, StudentAttendanceSummary> | null>(null);
  const { leaves, failed: leavesFailed } = useSheetLeaves(classData._id, date);
  const rows = sheet && leaves && withLeaves(sheet.rows, leaves, lesson);

  useEffect(() => {
    let ignore = false;
    fetchAdminSheet(classData, lesson, date).then(
      (data) => {
        if (ignore) return;
        setSheet(data);
        setFailed(false);
      },
      (error: unknown) => {
        logError("Không tải được điểm danh của buổi:", error);
        if (!ignore) setFailed(true);
      },
    );
    return () => {
      ignore = true;
    };
    // Buổi đổi thì component dựng lại theo key; cùng buổi chỉ có thể vừa được cấp mã.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.sessionId, attempt]);

  useEffect(() => {
    let ignore = false;
    fetchClassAttendanceSummary({ classId: classData._id, perStudent: true }).then(
      ({ items }) => {
        if (ignore) return;
        setStats(new Map((items[0]?.studentStats ?? []).map((s) => [s.studentId, s])));
      },
      (error: unknown) => logError("Không tải được tỉ lệ nghỉ của học sinh:", error),
    );
    return () => {
      ignore = true;
    };
  }, [classData._id, attempt]);

  // Đã có danh sách mà tải lại lỗi thì giữ danh sách, không làm mất phần đang sửa.
  useEffect(() => {
    if (failed && sheet) notify.warning("Chưa tải lại được danh sách. Số liệu đang hiện có thể đã cũ.");
  }, [failed, sheet]);

  if (failed && !sheet) {
    return (
      <LoadFailed
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      >
        Chưa tải được danh sách học sinh của buổi này.
      </LoadFailed>
    );
  }
  if (!rows) return <OverviewLoading>Đang tải danh sách học sinh...</OverviewLoading>;
  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-gray-600">Lớp học chưa có học sinh nào.</p>;
  }

  const canEdit = hasStarted(date, lesson);
  const phones = new Map(
    (classData.students as { _id: string; parentPhone?: string }[] | undefined)?.map((s) => [
      s._id,
      s.parentPhone,
    ]),
  );
  return (
    <>
      {!canEdit ? (
        <Notice icon={Clock} tone="gray" title="Chưa đến giờ điểm danh">
          Buổi học bắt đầu lúc {lesson.startTime}.
        </Notice>
      ) : !lesson.sessionId && hasEnded(date, lesson.endTime) ? (
        <Notice icon={Clock} tone="amber" title="Buổi này chưa ai điểm danh">
          Khi lưu cho một em, các em chưa điểm danh có thể bị tính vắng. Nên điểm danh đủ cả lớp.
        </Notice>
      ) : (
        sheet.hasReasons && (
          <Notice icon={History} tone="blue">
            Mọi lần đổi trạng thái đều được lưu lại. Đổi trạng thái đã có thì phải ghi lý do.
          </Notice>
        )
      )}
      {leavesFailed && (
        <p role="alert" className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Chưa tải được đơn xin nghỉ. Em có đơn có thể chưa hiện ở đây.
        </p>
      )}
      <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200">
        {rows.map((row) => (
          <AttendanceStudentRow
            key={row.studentId}
            row={row}
            lesson={lesson}
            date={date}
            canEdit={canEdit}
            hasReasons={sheet.hasReasons}
            editCount={sheet.edits.get(row.studentId) ?? 0}
            stats={stats && (stats.get(row.studentId) ?? { absent: 0, total: 0 })}
            parentPhone={phones.get(row.studentId)}
            onDraft={onDraft}
            onSaved={() => {
              setAttempt((n) => n + 1);
              onSaved();
            }}
          />
        ))}
      </ul>
    </>
  );
}

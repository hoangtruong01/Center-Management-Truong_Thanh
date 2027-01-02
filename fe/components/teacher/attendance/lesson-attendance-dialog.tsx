"use client";

/** Điểm danh một buổi trong lịch dạy: buổi của lớp mình và buổi dạy thay lớp khác (ATT-05). */
import { useEffect, useId, useState } from "react";
import MarkingNotice from "@/components/teacher/attendance/marking-notice";
import { OverviewLoading, Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { OpenLesson } from "@/components/teacher/schedule/teacher-week-grid";
import {
  classRoster,
  fetchSessionRoster,
  type AttendanceMark,
  type RosterStudent,
} from "@/lib/attendance/lesson-roster";
import { ATTENDANCE_ERROR, errorCode, MARK_CHOICES, MARK_TAG } from "@/lib/attendance/marks";
import { closedBy, fetchLessonWindows, type Closed } from "@/lib/attendance/marking";
import { useMarkingRules } from "@/lib/attendance/use-rules";
import { excusedText, leaveLabel, withLeaves, type AttendanceRow } from "@/lib/leave/attendance";
import { openLeave } from "@/lib/leave/open-leave";
import { useSheetLeaves } from "@/lib/leave/use-sheet-leaves";
import { logError } from "@/lib/log";
import { notify } from "@/lib/notify";
import { useNow } from "@/lib/overview/use-now";
import { vnClock } from "@/lib/overview/vn-clock";
import { lessonWindows, markingTime, type MarkingWindow } from "@/lib/schedule/class-time";
import { substituteOf } from "@/lib/schedule/substitute";
import { useAttendanceStore } from "@/lib/stores/attendance-store";
import { cn } from "@/lib/utils";

const statusOf = (error: unknown) =>
  (error as { response?: { status?: number } } | undefined)?.response?.status;

/** Buổi vừa bị nghỉ, dời hoặc giao cho người khác: lịch đang hiện đã cũ. */
const isOutdated = (status: number | undefined) => status === 404 || status === 409;

interface LessonAttendanceDialogProps {
  open: OpenLesson;
  /** Id giáo viên đang xem. */
  teacherId: string;
  onClose: () => void;
  onSaved: () => void;
  /** Server báo buổi đã đổi: tải lại lịch, hộp vẫn mở để đọc lý do. */
  onOutdated: () => void;
}

export default function LessonAttendanceDialog({
  open: { lesson, classData, date },
  teacherId,
  onClose,
  onSaved,
  onOutdated,
}: LessonAttendanceDialogProps) {
  const { sessionId } = lesson;
  // Như giáo viên đã bấm, chưa tính đơn xin nghỉ. null: đang tải.
  const [marks, setMarks] = useState<RosterStudent[] | null>(() =>
    sessionId ? null : classRoster(classData),
  );
  const { leaves, failed: leavesFailed, reload: reloadLeaves } = useSheetLeaves(lesson.classId, date);
  const rows = marks && leaves && withLeaves(marks, leaves, lesson);
  const [autoAbsentAt, setAutoAbsentAt] = useState<string | null>(null);
  /** Các lượt mở theo máy chủ; null khi chưa tải xong hoặc BE cũ, khi đó tính theo giờ buổi. */
  const [serverWindows, setServerWindows] = useState<MarkingWindow[] | null>(null);
  /** Máy chủ vừa từ chối vì ngoài giờ mở: theo câu trả lời này dù đồng hồ của máy chạy lệch. */
  const [closed, setClosed] = useState<Closed | null>(null);
  const rules = useMarkingRules();
  const now = useNow();
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [note, setNote] = useState("");
  const [saveError, setSaveError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const markTimetableAttendance = useAttendanceStore((s) => s.markTimetableAttendance);
  const confirm = useConfirm();
  const id = useId();

  useEffect(() => {
    if (!sessionId) return;
    let ignore = false;
    fetchSessionRoster(sessionId, classData).then(
      (roster) => {
        if (ignore) return;
        setMarks(roster.students);
        setAutoAbsentAt(roster.autoAbsentAt);
        setServerWindows(roster.windows);
      },
      (error: unknown) => {
        logError("Không tải được danh sách điểm danh:", error);
        if (ignore) return;
        const status = statusOf(error);
        setLoadError(
          status === 404
            ? "Buổi này không còn trong lịch dạy của thầy/cô. Lịch đã được tải lại."
            : "Chưa tải được danh sách học sinh của buổi này.",
        );
        if (isOutdated(status)) onOutdated();
      },
    );
    return () => {
      ignore = true;
    };
    // Chỉ tải khi mở hộp hoặc thử lại: tải lại giữa chừng sẽ xoá các ô đang chọn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, attempt]);

  // Ô lịch cố định chưa có bản ghi buổi: hỏi riêng giờ mở, lỗi thì vẫn theo giờ buổi.
  useEffect(() => {
    if (sessionId) return;
    let ignore = false;
    void fetchLessonWindows(lesson, date).then((windows) => {
      if (!ignore) setServerWindows(windows);
    });
    return () => {
      ignore = true;
    };
  }, [sessionId, lesson, date]);

  const windows = serverWindows ?? lessonWindows(date, lesson, rules);
  const markingAt = (time: Date) =>
    closed && !(closed.state !== "locked" && closed.until && time >= closed.until)
      ? closed
      : markingTime(windows, time);
  const marking = markingAt(now);
  const canEdit = marking.state === "open";
  const substitute = substituteOf(lesson, teacherId);
  const students = rows ?? [];
  const attended = students.filter((r) => r.status === "present" || r.status === "late").length;
  const absent = students.filter((r) => r.status === "absent").length;
  const excused = students.filter((r) => r.status === "excused").length;
  const unmarked = students.filter((r) => !r.status).length;
  // Lượt cuối: đóng xong thì hệ thống ghi vắng. Ô lịch chưa có bản ghi buổi thì không tự ghi.
  const isLastWindow = marking.until?.getTime() === windows.at(-1)?.closesAt.getTime();
  const willAutoAbsent = isLastWindow && !!autoAbsentAt && vnClock(autoAbsentAt) > now;

  const mark = (studentId: string, status: AttendanceMark) => {
    setSaveError("");
    setIsDirty(true);
    setMarks(
      (list) =>
        list?.map((r) => (r.studentId === studentId ? { ...r, status, auto: false } : r)) ?? null,
    );
  };

  /** Em đang hiện "Có phép" mà đơn không còn: tải lại riêng các em đó, giữ các ô đã chọn. */
  const refreshExcused = async () => {
    reloadLeaves();
    const saved = new Map<string, RosterStudent>();
    try {
      if (sessionId) {
        const { students: list } = await fetchSessionRoster(sessionId, classData);
        for (const student of list) saved.set(student.studentId, student);
      }
    } catch (error: unknown) {
      logError("Không tải lại được danh sách điểm danh:", error);
      return;
    }
    setMarks(
      (list) =>
        list?.map((r) =>
          r.status === "excused" ? (saved.get(r.studentId) ?? { ...r, status: null }) : r,
        ) ?? null,
    );
  };

  const save = async () => {
    const records = students.flatMap(({ studentId, status }) =>
      status ? [{ studentId, status }] : [],
    );
    // Vừa qua giờ đóng mà đồng hồ trên màn chưa kịp nhảy: giữ các ô đã chọn, câu báo ở đầu hộp.
    const current = markingAt(vnClock(new Date()));
    if (current.state !== "open") {
      setClosed(current);
      return;
    }
    if (records.length === 0) {
      setSaveError("Chọn trạng thái cho ít nhất một học sinh rồi lưu.");
      return;
    }
    setSaveError("");
    setIsSaving(true);
    try {
      // Thông báo vắng, đi muộn cho học sinh và phụ huynh do BE gửi, mỗi buổi một lần.
      const saved = await markTimetableAttendance({
        classId: lesson.classId,
        date: date.toISOString(),
        // Một ngày có thể có cả buổi thường và buổi bù: gửi giờ để BE ghi đúng buổi.
        startTime: lesson.startTime,
        records,
        note: note || undefined,
      });
      notify.success(
        [
          `Đã lưu điểm danh ${classData?.name ?? ""}`.trim() + ".",
          excusedText(students, saved.attendanceRecords ?? []),
        ]
          .join(" ")
          .trim(),
      );
      onSaved();
    } catch (error: unknown) {
      // Giữ hộp và các ô đã chọn để thử lại.
      setIsSaving(false);
      const { message, cause } = error as Error;
      const status = statusOf(cause);
      const code = errorCode(cause);
      if (code === ATTENDANCE_ERROR.closed) {
        setClosed(closedBy(cause));
        return;
      }
      if (code === ATTENDANCE_ERROR.excusedByLeaveOnly) {
        setSaveError(
          'Chưa lưu được. Có em đang ghi "Có phép" mà không còn đơn xin nghỉ đã duyệt. Danh sách vừa được cập nhật, kiểm tra lại rồi bấm lưu.',
        );
        void refreshExcused();
        return;
      }
      setSaveError(
        status ? message : "Chưa lưu được vì mất kết nối. Kiểm tra mạng rồi bấm lưu lại.",
      );
      if (isOutdated(status)) onOutdated();
    }
  };

  // Bấm nhầm ra ngoài hộp hoặc Escape cũng đi qua đây.
  const close = async () => {
    if (isDirty) {
      const isLeaving = await confirm({
        title: "Đóng mà không lưu điểm danh?",
        description: "Các lựa chọn và ghi chú vừa nhập sẽ mất.",
        confirmLabel: "Đóng, không lưu",
        danger: true,
      });
      if (!isLeaving) return;
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-3xl p-4 sm:p-6">
        <DialogHeader className="mb-4 space-y-0 pr-8 text-left">
          <DialogTitle className="text-xl font-bold text-gray-900">Điểm danh</DialogTitle>
          <DialogDescription className="text-gray-600">
            {lesson.className} -{" "}
            {date.toLocaleDateString("vi-VN", {
              weekday: "long",
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </DialogDescription>
          <DialogDescription className="text-gray-600">
            {lesson.startTime} - {lesson.endTime}
            {lesson.room && ` | Phòng: ${lesson.room}`}
            {substitute === "me" && " | Dạy thay"}
          </DialogDescription>
          {substitute === "other" && (
            <DialogDescription className="text-amber-800">
              {lesson.teacherName} dạy thay buổi này
            </DialogDescription>
          )}
        </DialogHeader>

        <MarkingNotice
          marking={marking}
          reopensAt={windows.find(({ opensAt }) => opensAt > now)?.opensAt ?? null}
          unsaved={isDirty}
          unmarked={rows && willAutoAbsent ? unmarked : 0}
        />

        <div className="grid grid-cols-2 gap-3 mb-4 sm:grid-cols-4">
          <Count label="Tổng học sinh" value={rows?.length} box="bg-blue-50 border-blue-100" />
          <Count
            label="Có mặt"
            value={rows ? attended : undefined}
            box="bg-green-50 border-green-100"
            number="text-green-700"
          />
          <Count
            label="Vắng mặt"
            value={rows ? absent : undefined}
            box="bg-red-50 border-red-100"
            number="text-red-600"
          />
          <Count
            label="Có phép"
            value={rows ? excused : undefined}
            box="bg-violet-50 border-violet-100"
            number="text-violet-700"
          />
        </div>

        {leavesFailed && (
          <p role="alert" className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Chưa tải được đơn xin nghỉ. Em có đơn có thể chưa hiện ở đây.
          </p>
        )}

        {loadError ? (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            {loadError}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setLoadError("");
                setAttempt((n) => n + 1);
              }}
            >
              Thử lại
            </Button>
          </div>
        ) : !rows ? (
          <OverviewLoading>Đang tải danh sách học sinh...</OverviewLoading>
        ) : rows.length === 0 ? (
          <div className="text-center py-8 text-gray-600">Lớp học chưa có học sinh nào</div>
        ) : (
          <ul className="space-y-3 mb-4">
            {rows.map((row) => (
              <StudentRow
                key={row.studentId}
                row={row}
                canEdit={canEdit}
                isSaving={isSaving}
                onMark={(status) => mark(row.studentId, status)}
              />
            ))}
          </ul>
        )}

        {(canEdit || isDirty) && (
          <div className="mb-4">
            <label
              htmlFor={`${id}-note`}
              className="block text-sm font-semibold text-gray-900 mb-2"
            >
              Ghi chú buổi học
            </label>
            <textarea
              id={`${id}-note`}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              rows={3}
              readOnly={!canEdit}
              maxLength={2000}
              placeholder="Ghi chú về buổi học, nội dung dạy, bài tập giao, v.v..."
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setIsDirty(true);
              }}
            />
          </div>
        )}

        {saveError && (
          <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {saveError}
          </p>
        )}

        <div className="flex gap-3">
          {canEdit && (
            <Button
              className="flex-1 bg-green-700 hover:bg-green-800"
              onClick={save}
              disabled={isSaving || students.length === 0}
            >
              {isSaving ? "Đang lưu..." : "Lưu điểm danh"}
            </Button>
          )}
          <Button variant="outline" className="flex-1" onClick={close}>
            Đóng
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Count({
  label,
  value,
  box,
  number = "text-gray-900",
}: {
  label: string;
  value: number | undefined;
  box: string;
  number?: string;
}) {
  return (
    <Card className={cn("p-3 text-center", box)}>
      <p className="text-sm text-gray-600">{label}</p>
      <p className={cn("text-2xl font-bold", number)}>{value ?? "—"}</p>
    </Card>
  );
}

function StudentRow({
  row,
  canEdit,
  isSaving,
  onMark,
}: {
  row: AttendanceRow;
  /** false: chỉ xem trạng thái. */
  canEdit: boolean;
  isSaving: boolean;
  onMark: (status: AttendanceMark) => void;
}) {
  const { leave } = row;
  const waiting = leave?.status === "pending";
  const tag = row.status && MARK_TAG[row.status];
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-gray-200 px-4 py-3">
      <div className="min-w-0 space-y-1">
        <p className="font-medium text-gray-900 wrap-break-word">{row.name}</p>
        {row.detail && <p className="text-xs text-gray-600 break-all">{row.detail}</p>}
        {row.auto && <p className="text-xs text-red-700">Hệ thống tự ghi vắng</p>}
        {(waiting || row.status === "excused") && (
          <div className="flex flex-wrap items-center gap-2">
            <Tag tone={waiting ? "amber" : "violet"}>{leave ? leaveLabel(leave) : "Có phép"}</Tag>
            {waiting && leave.requestId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-10"
                aria-label={`Xem đơn xin nghỉ của ${row.name}`}
                onClick={() => leave.requestId && openLeave(leave.requestId)}
              >
                Xem đơn
              </Button>
            )}
          </div>
        )}
      </div>
      {!canEdit ? (
        // "Có phép" đã có nhãn riêng dưới tên
        (row.status !== "excused" || waiting) && (
          <Tag tone={tag?.tone ?? "gray"}>{tag?.text ?? "Chưa điểm danh"}</Tag>
        )
      ) : (
        <div role="group" aria-label={`Điểm danh ${row.name}`} className="flex flex-wrap gap-2">
          {MARK_CHOICES.map(({ value, label, selected }) => (
            <Button
              key={value}
              type="button"
              variant={row.status === value ? "solid" : "outline"}
              aria-pressed={row.status === value}
              className={cn("whitespace-nowrap px-3 sm:px-4", row.status === value && selected)}
              onClick={() => onMark(value)}
              disabled={isSaving}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

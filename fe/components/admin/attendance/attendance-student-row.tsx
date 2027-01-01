"use client";

/** Một em trong bảng điểm danh của admin: trạng thái, ô sửa kèm lý do, lịch sử sửa. */
import { useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, History, Pencil, Phone } from "lucide-react";
import { LoadFailed, Tag } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { InlineIcon } from "@/components/ui/icon";
import { errorText, MSG_REASON, REASON_MIN, TEXT_MAX } from "@/lib/approvals/requests";
import { editorName, saveMark, type AttendanceChange } from "@/lib/attendance/admin-edit";
import type { AttendanceMark } from "@/lib/attendance/lesson-roster";
import { ATTENDANCE_ERROR, errorCode, MARK_CHOICES, MARK_TAG } from "@/lib/attendance/marks";
import { formatDateTime } from "@/lib/date";
import { leaveLabel, type AttendanceRow } from "@/lib/leave/attendance";
import { leaveHref } from "@/lib/leave/open-leave";
import { logError } from "@/lib/log";
import { pathOf } from "@/lib/navigation";
import { notify } from "@/lib/notify";
import { useGet } from "@/lib/paging/use-get";
import type { Lesson } from "@/lib/schedule/week-schedule";
import { cn } from "@/lib/utils";

/** Nghỉ từ mức này trong 30 ngày thì tô đỏ. */
const HIGH_ABSENCE_PERCENT = 20;

interface AttendanceStudentRowProps {
  row: AttendanceRow;
  lesson: Lesson;
  date: Date;
  canEdit: boolean;
  /** BE đã nhận lý do sửa. */
  hasReasons: boolean;
  editCount: number;
  /** 30 ngày gần nhất trong lớp này; null khi chưa tải được. */
  stats: { absent: number; total: number } | null;
  parentPhone?: string;
  onDraft: (studentId: string, isOpen: boolean) => void;
  onSaved: () => void;
}

export default function AttendanceStudentRow({
  row,
  lesson,
  date,
  canEdit,
  hasReasons,
  editCount,
  stats,
  parentPhone,
  onDraft,
  onSaved,
}: AttendanceStudentRowProps) {
  const [panel, setPanel] = useState<"edit" | "history" | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const { leave, status } = row;
  const waiting = leave?.status === "pending";
  const tag = status && MARK_TAG[status];
  const percent = stats?.total ? Math.round((stats.absent / stats.total) * 100) : 0;
  const leavePage = waiting && leave.requestId && leaveHref(`?leaveRequestId=${leave.requestId}`, "admin");

  const show = (next: typeof panel) => {
    setPanel(next);
    onDraft(row.studentId, next === "edit");
  };
  const closeEdit = () => {
    show(null);
    editButton.current?.focus();
  };

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-[1_1_200px]">
          <p className="wrap-break-word font-semibold text-gray-900">{row.name}</p>
          <p className="flex flex-wrap gap-x-3 text-xs text-gray-600">
            {row.detail && <span>{row.detail}</span>}
            {parentPhone && (
              <a
                href={`tel:${parentPhone}`}
                aria-label={`Gọi phụ huynh của ${row.name}: ${parentPhone}`}
                className="rounded font-medium text-blue-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <InlineIcon icon={Phone} />
                {parentPhone}
              </a>
            )}
          </p>
          {stats && stats.total > 0 && (
            <p
              className={cn(
                "text-xs",
                percent >= HIGH_ABSENCE_PERCENT ? "font-semibold text-red-700" : "text-gray-600",
              )}
            >
              Nghỉ {percent}% trong 30 ngày gần nhất ({stats.absent}/{stats.total} buổi)
            </p>
          )}
          {row.auto && <p className="text-xs text-red-700">Hệ thống tự ghi vắng</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {waiting && <Tag tone="amber">{leaveLabel(leave)}</Tag>}
          <Tag tone={tag?.tone ?? "gray"}>
            {status === "excused" && leave && !waiting
              ? leaveLabel(leave)
              : (tag?.text ?? "Chưa điểm danh")}
          </Tag>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          {leavePage && (
            <Link href={leavePage} className={LINK_BUTTON} aria-label={`Xem đơn xin nghỉ của ${row.name}`}>
              Xem đơn
            </Link>
          )}
          {editCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10"
              aria-label={`Lịch sử sửa của ${row.name}, ${editCount} lần`}
              aria-expanded={panel === "history"}
              aria-controls={panelId}
              // Đang sửa dở thì phải bấm Hủy hoặc Lưu trước, để không mất lý do đã gõ.
              disabled={panel === "edit"}
              onClick={() => show(panel === "history" ? null : "history")}
            >
              <History className="h-4 w-4" aria-hidden /> Lịch sử ({editCount})
            </Button>
          )}
          {canEdit && (
            <Button
              ref={editButton}
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10"
              aria-label={`${status ? "Sửa điểm danh của" : "Điểm danh"} ${row.name}`}
              aria-expanded={panel === "edit"}
              aria-controls={panelId}
              disabled={panel === "edit"}
              onClick={() => show("edit")}
            >
              <Pencil className="h-4 w-4" aria-hidden /> {status ? "Sửa" : "Điểm danh"}
            </Button>
          )}
        </div>
      </div>
      {panel && (
        <div id={panelId} className="mt-3 rounded-xl bg-gray-50 p-4">
          {panel === "history" ? (
            <ChangeList sessionId={lesson.sessionId!} studentId={row.studentId} version={editCount} />
          ) : (
            <EditForm
              row={row}
              lesson={lesson}
              date={date}
              hasReasons={hasReasons}
              onCancel={closeEdit}
              onSaved={() => {
                closeEdit();
                onSaved();
              }}
            />
          )}
        </div>
      )}
    </li>
  );
}

const LINK_BUTTON =
  "inline-flex min-h-10 items-center rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

function EditForm({
  row,
  lesson,
  date,
  hasReasons,
  onCancel,
  onSaved,
}: {
  row: AttendanceRow;
  lesson: Lesson;
  date: Date;
  hasReasons: boolean;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { status: current, leave } = row;
  const [status, setStatus] = useState<AttendanceMark | null>(current);
  const [reason, setReason] = useState("");
  const [statusError, setStatusError] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  /** Server đòi lý do dù bảng đang hiện là chưa điểm danh: em vừa được ghi trạng thái. */
  const [isAsked, setIsAsked] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const needsReason = isAsked || (hasReasons && current !== null);

  const askReason = (message: string) => {
    setIsAsked(true);
    setReasonError(message);
    // Ô lý do có thể vừa mới hiện ra
    requestAnimationFrame(() => reasonRef.current?.focus());
  };

  const save = async () => {
    const text = reason.trim();
    const sameStatus = !status || status === current;
    setSaveError("");
    setStatusError(
      !sameStatus
        ? status === "absent" && current === "excused" && leave?.status === "approved"
          ? "Em có đơn xin nghỉ đã duyệt nên vắng được ghi là có phép."
          : ""
        : current
          ? "Chọn trạng thái khác trạng thái hiện tại."
          : "Chọn trạng thái cho em này.",
    );
    const badReason = needsReason && text.length < REASON_MIN;
    setReasonError(badReason ? MSG_REASON : "");
    if (sameStatus || (status === "absent" && current === "excused" && leave?.status === "approved")) return;
    if (badReason) {
      reasonRef.current?.focus();
      return;
    }
    setIsSaving(true);
    try {
      const saved = await saveMark(lesson, date, {
        studentId: row.studentId,
        status,
        ...(needsReason ? { reason: text } : {}),
      });
      notify.success(
        saved === "excused"
          ? `${row.name} có đơn đã duyệt nên được ghi có phép.`
          : `Đã lưu điểm danh của ${row.name}.`,
      );
      onSaved();
    } catch (error: unknown) {
      logError("Không lưu được điểm danh:", error);
      setIsSaving(false);
      if (errorCode(error) === ATTENDANCE_ERROR.reasonRequired) {
        askReason(current ? MSG_REASON : `Em này vừa được ghi trạng thái. ${MSG_REASON}`);
        return;
      }
      setSaveError(errorText(error, "Chưa lưu được điểm danh. Kiểm tra mạng rồi bấm lưu lại."));
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <p id={`${id}-status`} className="mb-1.5 text-sm font-semibold text-gray-900">
          {current ? "Đổi thành" : "Trạng thái"}
        </p>
        <div role="group" aria-labelledby={`${id}-status`} className="flex flex-wrap gap-2">
          {MARK_CHOICES.map(({ value, label, selected }, i) => (
            <Button
              key={value}
              type="button"
              autoFocus={i === 0}
              variant={status === value ? "solid" : "outline"}
              aria-pressed={status === value}
              className={cn("min-h-10 whitespace-nowrap px-3 sm:px-4", status === value && selected)}
              disabled={isSaving}
              onClick={() => {
                setStatus(value);
                setStatusError("");
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        {statusError && (
          <p role="alert" className="mt-1.5 text-sm text-red-700">
            {statusError}
          </p>
        )}
        {current !== "excused" && (
          <p className="mt-1.5 text-[13px] text-gray-600">
            &quot;Có phép&quot; chỉ ghi khi đơn xin nghỉ của em đã được duyệt.{" "}
            <Link
              href={pathOf("admin", "requests")}
              className="rounded font-semibold text-blue-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              Mở mục duyệt đơn
            </Link>
          </p>
        )}
      </div>

      {needsReason && (
        <div>
          <label htmlFor={`${id}-reason`} className="mb-1.5 block text-sm font-semibold text-gray-900">
            Lý do sửa (bắt buộc)
          </label>
          <textarea
            ref={reasonRef}
            id={`${id}-reason`}
            rows={3}
            maxLength={TEXT_MAX}
            value={reason}
            placeholder="Ví dụ: giáo viên báo chọn nhầm dòng"
            aria-required
            aria-invalid={!!reasonError}
            aria-describedby={reasonError ? `${id}-reason-error` : undefined}
            disabled={isSaving}
            onChange={(e) => {
              setReason(e.target.value);
              setReasonError("");
            }}
            className={cn(
              "w-full rounded-lg border bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500",
              reasonError ? "border-red-600" : "border-gray-300",
            )}
          />
          {reasonError && (
            <p id={`${id}-reason-error`} role="alert" className="text-sm text-red-700">
              {reasonError}
            </p>
          )}
        </div>
      )}

      {saveError && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {saveError}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="min-h-10" disabled={isSaving} onClick={onCancel}>
          Hủy
        </Button>
        <Button type="button" className="min-h-10" disabled={isSaving} onClick={save}>
          {isSaving ? "Đang lưu..." : "Lưu thay đổi"}
        </Button>
      </div>
    </div>
  );
}

function ChangeList({
  sessionId,
  studentId,
  version,
}: {
  sessionId: string;
  studentId: string;
  version: number;
}) {
  const { data, error, retry } = useGet<AttendanceChange[]>(
    "/attendance/history",
    { sessionId, studentId },
    version,
  );
  if (error) return <LoadFailed onRetry={retry}>Chưa tải được lịch sử sửa.</LoadFailed>;
  if (!data) {
    return (
      <p role="status" className="text-sm text-gray-600">
        Đang tải lịch sử sửa...
      </p>
    );
  }
  return (
    <ol aria-label="Lịch sử sửa, mới nhất trước" className="space-y-3">
      {data.toReversed().map((change, i) => (
        <li key={data.length - i} className="space-y-1 text-sm">
          <p className="flex flex-wrap items-center gap-1.5">
            <Tag tone={MARK_TAG[change.from].tone}>{MARK_TAG[change.from].text}</Tag>
            <ArrowRight className="h-4 w-4 text-gray-600" role="img" aria-label="đổi thành" />
            <Tag tone={MARK_TAG[change.to].tone}>{MARK_TAG[change.to].text}</Tag>
          </p>
          <p className="text-[13px] text-gray-600">
            {editorName(change)}, {formatDateTime(change.at)}
          </p>
          {change.reason && (
            <p className="wrap-break-word whitespace-pre-line text-gray-900">Lý do: {change.reason}</p>
          )}
        </li>
      ))}
    </ol>
  );
}

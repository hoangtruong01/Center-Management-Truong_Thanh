"use client";

/**
 * "Buổi chờ duyệt" trong tab Lịch của admin.
 * Buổi do giáo viên tạo hoặc dời giờ ở trạng thái "pending" cho tới khi admin duyệt.
 * Duyệt: PATCH status "approved". Từ chối: PATCH status "cancelled" (+ cancelReason nếu có);
 * từ chối yêu cầu dời giờ thì kết quả đọc từ status API trả về (xem reviewNotice).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import ApproveMoveDialog from "@/components/admin/notify/approve-move-dialog";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useModalFocus } from "@/components/ui/use-modal-focus";
import api from "@/lib/api";
import { notify } from "@/lib/notify";
import { focusOn, removeRow } from "@/lib/remove-row";
import {
  Session,
  SessionStatus,
  SessionType,
  checkSessionConflict,
  getSessionClassName,
  getSessionTeacherName,
  sessionErrorMessage,
  type StudentConflicts,
} from "@/lib/stores/schedule-store";
import {
  formatSlot,
  hasStarted,
  reviewNotice,
  type MoveRequest,
  type PendingSession,
} from "@/lib/schedule/move-request";
import StudentConflictList from "./student-conflict-list";
import { logError } from "@/lib/log";

const LOOKBACK_DAYS = 30; // buổi chờ duyệt đã quá giờ vẫn hiện để admin từ chối
const LOOKAHEAD_DAYS = 60;
const CONFLICT_CHECK_LIMIT = 20;
const REASON_MAX = 500;
const NOTICE_MS = 5000; // câu báo có ngày giờ, cần đủ lâu để đọc

const TYPE_LABEL: Record<SessionType, string> = {
  [SessionType.Regular]: "Buổi thường",
  [SessionType.Makeup]: "Học bù",
  [SessionType.Exam]: "Kiểm tra",
};

/** Buổi không gán riêng ai thì giáo viên của lớp dạy. */
const teacherIdOf = (s: Session): string | undefined => {
  const teacher = s.teacherId || (typeof s.classId === "object" ? s.classId?.teacherId : undefined);
  return typeof teacher === "string" ? teacher : teacher?._id;
};
const classIdOf = (s: Session): string | undefined =>
  !s.classId ? undefined : typeof s.classId === "string" ? s.classId : s.classId._id;

/** Trùng của 1 buổi chờ duyệt: tên lớp trùng lịch GV, và HS trùng lịch lớp khác. */
interface SessionConflicts {
  teacher: string[];
  students: StudentConflicts | null;
}
const NO_CONFLICTS: SessionConflicts = { teacher: [], students: null };

/**
 * Trùng giờ theo id buổi. Giáo viên trùng giờ thì server không cho duyệt (409 TEACHER_CONFLICT);
 * học sinh trùng giờ chỉ là cảnh báo.
 */
async function findConflicts(list: Session[]): Promise<Record<string, SessionConflicts>> {
  const entries = await Promise.all(
    list.slice(0, CONFLICT_CHECK_LIMIT).map(async (s): Promise<[string, SessionConflicts]> => {
      const teacherId = teacherIdOf(s);
      const classId = classIdOf(s);
      if (!teacherId && !classId) return [s._id, NO_CONFLICTS];
      try {
        const r = await checkSessionConflict({
          ...(teacherId ? { teacherId } : {}),
          ...(classId ? { classId } : {}),
          startTime: s.startTime,
          endTime: s.endTime,
          excludeSessionId: s._id,
        });
        return [
          s._id,
          {
            teacher: (r.conflicts ?? []).map(getSessionClassName),
            students: r.studentConflicts ?? null,
          },
        ];
      } catch {
        return [s._id, NO_CONFLICTS];
      }
    }),
  );
  return Object.fromEntries(entries);
}

export default function PendingSessionsPanel({
  branchId,
  onChanged,
}: {
  branchId?: string;
  /** Gọi sau khi duyệt/từ chối để lịch bên dưới tải lại. */
  onChanged: () => void;
}) {
  const [items, setItems] = useState<PendingSession[]>([]);
  const [conflicts, setConflicts] = useState<Record<string, SessionConflicts>>({});
  const [collapsed, setCollapsed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** Cơ sở vừa xử lý xong buổi cuối cùng. */
  const [clearedBranch, setClearedBranch] = useState<string | null>(null);
  const branchKey = branchId ?? "";
  const clearedRef = useRef<HTMLDivElement>(null);
  // Lấy từ danh sách để hộp từ chối theo dữ liệu mới, và tự đóng khi buổi đã được người khác xử lý.
  const rejecting = items.find((s) => s._id === rejectingId);

  const approving = items.find((s) => s._id === approvingId);

  /** Trả danh sách mới; lỗi thì trả null. `keepOnError`: tải lại bị lỗi thì giữ danh sách đang hiện. */
  const load = useCallback(async (keepOnError = false): Promise<PendingSession[] | null> => {
    try {
      const now = Date.now();
      const res = await api.get<PendingSession[]>("/sessions/schedule", {
        params: {
          startDate: new Date(now - LOOKBACK_DAYS * 86_400_000).toISOString(),
          endDate: new Date(now + LOOKAHEAD_DAYS * 86_400_000).toISOString(),
          status: SessionStatus.Pending,
          ...(branchId ? { branchId } : {}),
        },
      });
      const list = (Array.isArray(res.data) ? res.data : []).filter(
        (s) => s.status === SessionStatus.Pending,
      );
      setItems(list);
      void findConflicts(list).then(setConflicts);
      return list;
    } catch (err) {
      logError("Không tải được buổi chờ duyệt:", err);
      if (!keepOnError) setItems([]);
      return null;
    }
  }, [branchId]);

  useEffect(() => {
    load();
  }, [load]);

  /** Người khác đã xử lý, dòng đang đứng sắp biến mất: đưa bàn phím về đầu bảng, không để rơi ra đầu trang. */
  const focusPanel = () => toggleRef.current?.focus({ preventScroll: true });

  const decide = async (
    s: PendingSession,
    status: SessionStatus.Approved | SessionStatus.Cancelled,
    { reason, notified }: { reason?: string; notified?: number } = {},
  ) => {
    if (busyId) return;
    setBusyId(s._id);
    try {
      const body: Record<string, unknown> = { status };
      if (reason) body.cancelReason = reason;
      const { data } = await api.patch<Session>(`/sessions/${s._id}`, body);
      const notice = reviewNotice(status, s, data, notified);
      notify[notice.kind](notice.message, NOTICE_MS);
      setRejectingId(null);
      setApprovingId(null);
      await removeRow(
        listRef.current?.querySelector<HTMLElement>(`[data-session="${s._id}"]`),
        () => {
          setItems((prev) => prev.filter((x) => x._id !== s._id));
          if (items.length === 1) setClearedBranch(branchKey);
        },
        { rest: () => clearedRef.current },
      );
      onChanged();
    } catch (err) {
      notify.error(
        sessionErrorMessage(
          err,
          status === SessionStatus.Approved ? "Không duyệt được buổi học" : "Không từ chối được buổi học",
        ),
      );
      // Buổi vừa được người khác xử lý, hoặc lịch đã đổi: tải lại để thấy tình trạng mới.
      const code = (err as { response?: { status?: number } })?.response?.status;
      if (code === 404 || code === 409) {
        onChanged();
        const list = await load(true);
        if (list?.length === 0) {
          setClearedBranch(branchKey);
          requestAnimationFrame(() => focusOn(clearedRef.current));
        } else if (list && !list.some((x) => x._id === s._id)) focusPanel();
      }
    } finally {
      setBusyId(null);
    }
  };

  if (items.length === 0) {
    return (
      clearedBranch === branchKey && (
        <Card className="bg-white px-4 py-3">
          <div ref={clearedRef} role="status" className="flex items-center gap-2 text-sm outline-none">
            <CheckCircle className="h-5 w-5 shrink-0 text-green-700" aria-hidden />
            <p className="font-semibold text-gray-900">Đã xử lý hết buổi chờ duyệt</p>
          </div>
        </Card>
      )
    );
  }

  return (
    <Card className="border border-amber-200 bg-amber-50 p-0">
      <button
        ref={toggleRef}
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
        aria-expanded={!collapsed}
      >
        <span className="font-semibold text-gray-900">
          Buổi chờ duyệt <span className="text-amber-700">({items.length})</span>
        </span>
        <span className="flex items-center gap-1 text-sm text-gray-500">
          {collapsed ? "Mở" : "Thu gọn"}
          {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </span>
      </button>

      {!collapsed && (
        <ul ref={listRef} className="divide-y divide-amber-100 overflow-x-clip border-t border-amber-100">
          {items.map((s) => {
            const started = hasStarted(s);
            const move = s.moveRequest;
            const clash = conflicts[s._id]?.teacher ?? [];
            const studentClash = conflicts[s._id]?.students;
            const requester = move
              ? move.requestedBy?.name && `${move.requestedBy.name} xin dời giờ`
              : s.createdBy?.name && `Tạo bởi ${s.createdBy.name}`;
            const busy = busyId === s._id;
            return (
              <li
                key={s._id}
                data-session={s._id}
                className="flex flex-col gap-2 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 md:flex-row md:items-center md:justify-between"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <span className="font-medium text-gray-900">
                      {getSessionClassName(s)} · {getSessionTeacherName(s)}
                    </span>
                    <span className="text-sm text-gray-700">
                      {move && <>Dời từ {formatSlot(move)} sang </>}
                      <span className={move ? "font-medium text-gray-900" : undefined}>
                        {formatSlot(s)}
                      </span>
                    </span>
                    {started && (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                        Đã quá giờ
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-600">
                    {TYPE_LABEL[s.type] ?? "Buổi học"}
                    {requester && ` · ${requester}`}
                    {s.note && ` · Ghi chú: ${s.note}`}
                  </p>
                  {clash.length > 0 && (
                    <p className="flex items-center gap-1 text-sm text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Giáo viên trùng giờ với {clash.join(", ")}, cần dời hoặc từ chối
                    </p>
                  )}
                  {studentClash && studentClash.total > 0 && (
                    <StudentConflictList conflicts={studentClash} compact note={null} />
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setRejectingId(s._id)}
                    className="border-red-200 text-red-600 hover:bg-red-50"
                  >
                    Từ chối
                  </Button>
                  {!started && (
                    <Button
                      size="sm"
                      // Không dùng disabled: nút đang đứng mà bị khoá thì mất vị trí bàn phím.
                      aria-disabled={busy}
                      onClick={() => (move ? setApprovingId(s._id) : decide(s, SessionStatus.Approved))}
                      className="bg-blue-600 text-white hover:bg-blue-700 aria-disabled:opacity-60"
                    >
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Đang duyệt" /> : "Duyệt"}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {approving?.moveRequest && (
        <ApproveMoveDialog
          session={approving}
          move={approving.moveRequest}
          teacherId={teacherIdOf(approving)}
          classId={classIdOf(approving)}
          busy={busyId === approving._id}
          onClose={() => setApprovingId(null)}
          onReject={() => {
            setApprovingId(null);
            setRejectingId(approving._id);
          }}
          onApprove={(notified) => decide(approving, SessionStatus.Approved, { notified })}
        />
      )}

      {rejecting && (
        <RejectDialog
          session={rejecting}
          busy={busyId === rejecting._id}
          onCancel={() => setRejectingId(null)}
          onConfirm={(reason) => decide(rejecting, SessionStatus.Cancelled, { reason })}
        />
      )}
    </Card>
  );
}

function RejectDialog({
  session,
  busy,
  onCancel,
  onConfirm,
}: {
  session: PendingSession;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason?: string) => void;
}) {
  const [reason, setReason] = useState("");
  const move = session.moveRequest;
  const keepRef = useModalFocus(() => {
    if (!busy) onCancel();
  });

  /** Tab đi vòng trong hộp, không ra trang phía sau. */
  const keepTabInside = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const fields = e.currentTarget.querySelectorAll<HTMLElement>(
      "textarea:not(:disabled), button:not(:disabled)",
    );
    const first = fields[0];
    const last = fields[fields.length - 1];
    if (document.activeElement !== (e.shiftKey ? first : last)) return;
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-title"
      aria-describedby="reject-effect"
      onKeyDown={keepTabInside}
    >
      <Card className="max-h-full w-full max-w-md overflow-y-auto p-6">
        <h3 id="reject-title" className="text-lg font-semibold text-gray-900">
          {move ? "Từ chối yêu cầu dời giờ" : "Từ chối buổi học"}
        </h3>
        <div id="reject-effect" className="mt-1 space-y-2 text-sm text-gray-600">
          {move ? (
            <>
              <p>
                {getSessionClassName(session)} · xin dời sang {formatSlot(session)}.
              </p>
              <MoveRejectEffect move={move} />
            </>
          ) : (
            <p>
              {getSessionClassName(session)} · {formatSlot(session)}. Buổi sẽ chuyển sang &quot;Đã huỷ&quot;.
            </p>
          )}
        </div>
        <label className="mt-4 block text-sm font-medium text-gray-700" htmlFor="reject-reason">
          Lý do (không bắt buộc)
        </label>
        <textarea
          id="reject-reason"
          value={reason}
          maxLength={REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          placeholder="Ví dụ: trùng lịch phòng, đề nghị chọn giờ khác"
          className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <p className="mt-1 text-right text-xs text-gray-500">
          {reason.length}/{REASON_MAX}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button ref={keepRef} variant="outline" onClick={onCancel} disabled={busy}>
            Giữ lại
          </Button>
          <Button
            onClick={() => onConfirm(reason.trim() || undefined)}
            aria-disabled={busy}
            className="bg-red-600 text-white hover:bg-red-700 aria-disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-label="Đang từ chối" />
            ) : move ? (
              "Từ chối dời giờ"
            ) : (
              "Từ chối buổi"
            )}
          </Button>
        </div>
      </Card>
    </div>
  );
}

/** Việc sẽ xảy ra với buổi học khi không cho dời. Kết quả thật do API quyết định. */
function MoveRejectEffect({ move }: { move: MoveRequest }) {
  const slot = <span className="font-medium text-gray-900">{formatSlot(move)}</span>;
  return hasStarted(move) ? (
    <p>
      Giờ đã duyệt là {slot}, đã qua, nên buổi sẽ chuyển thành nghỉ. Nếu buổi đã được điểm danh thì
      vẫn tính là đã học.
    </p>
  ) : (
    <p>
      Buổi sẽ về giờ đã duyệt: {slot}. Nếu giờ đó giáo viên hoặc lớp đã có buổi khác thì buổi chuyển
      thành nghỉ.
    </p>
  );
}

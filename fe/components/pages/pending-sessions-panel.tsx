"use client";

/**
 * "Buổi chờ duyệt" trong tab Lịch của admin.
 * Buổi do giáo viên tạo hoặc dời giờ ở trạng thái "pending" cho tới khi admin duyệt.
 * Duyệt: PATCH status "approved". Từ chối: PATCH status "cancelled" (+ cancelReason nếu có).
 */
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import api from "@/lib/api";
import { notify } from "@/lib/notify";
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
import StudentConflictList from "./student-conflict-list";
import { logError } from "@/lib/log";

const LOOKBACK_DAYS = 30; // buổi chờ duyệt đã quá giờ vẫn hiện để admin từ chối
const LOOKAHEAD_DAYS = 60;
const CONFLICT_CHECK_LIMIT = 20;
const REASON_MAX = 500;

const WEEKDAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
const pad = (n: number) => String(n).padStart(2, "0");

function formatSlot(s: Session): string {
  const start = new Date(s.startTime);
  const end = new Date(s.endTime);
  return `${WEEKDAYS[start.getDay()]} ${pad(start.getDate())}/${pad(start.getMonth() + 1)}, ${pad(
    start.getHours(),
  )}:${pad(start.getMinutes())}–${pad(end.getHours())}:${pad(end.getMinutes())}`;
}

const TYPE_LABEL: Record<SessionType, string> = {
  [SessionType.Regular]: "Buổi thường",
  [SessionType.Makeup]: "Học bù",
  [SessionType.Exam]: "Kiểm tra",
};

const teacherIdOf = (s: Session): string | undefined =>
  !s.teacherId ? undefined : typeof s.teacherId === "string" ? s.teacherId : s.teacherId._id;
const classIdOf = (s: Session): string | undefined =>
  !s.classId ? undefined : typeof s.classId === "string" ? s.classId : s.classId._id;

/** Trùng của 1 buổi chờ duyệt: tên lớp trùng lịch GV, và HS trùng lịch lớp khác. */
interface SessionConflicts {
  teacher: string[];
  students: StudentConflicts | null;
}
const NO_CONFLICTS: SessionConflicts = { teacher: [], students: null };

export default function PendingSessionsPanel({
  branchId,
  onChanged,
}: {
  branchId?: string;
  /** Gọi sau khi duyệt/từ chối để lịch bên dưới tải lại. */
  onChanged: () => void;
}) {
  const [items, setItems] = useState<Session[]>([]);
  const [conflicts, setConflicts] = useState<Record<string, SessionConflicts>>({});
  const [loading, setLoading] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Session | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const now = Date.now();
      const res = await api.get<Session[]>("/sessions/schedule", {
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

      // Cảnh báo trùng giờ của giáo viên và của HS trong lớp (chỉ cảnh báo, không chặn duyệt)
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
      setConflicts(Object.fromEntries(entries));
    } catch (err) {
      logError("Không tải được buổi chờ duyệt:", err);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (s: Session, status: SessionStatus, reason?: string) => {
    setBusyId(s._id);
    try {
      const body: Record<string, unknown> = { status };
      if (reason) body.cancelReason = reason;
      await api.patch(`/sessions/${s._id}`, body);
      setItems((prev) => prev.filter((x) => x._id !== s._id));
      notify.success(
        status === SessionStatus.Approved ? "Đã duyệt buổi học" : "Đã từ chối buổi học",
      );
      setRejecting(null);
      onChanged();
    } catch (err) {
      notify.error(
        sessionErrorMessage(
          err,
          status === SessionStatus.Approved ? "Không duyệt được buổi học" : "Không từ chối được buổi học",
        ),
      );
      // Có thể buổi đã được người khác xử lý: tải lại danh sách
      if ((err as { response?: { status?: number } })?.response?.status === 404) load();
    } finally {
      setBusyId(null);
    }
  };

  if (loading && items.length === 0) return null;
  if (items.length === 0) return null;

  const now = Date.now();

  return (
    <Card className="border-amber-200 bg-amber-50/40 p-0">
      <button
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
        <ul className="divide-y divide-amber-100 border-t border-amber-100">
          {items.map((s) => {
            const started = new Date(s.startTime).getTime() <= now;
            const clash = conflicts[s._id]?.teacher ?? [];
            const studentClash = conflicts[s._id]?.students;
            const creator = s.createdBy?.name;
            const busy = busyId === s._id;
            return (
              <li key={s._id} className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <span className="font-medium text-gray-900">
                      {getSessionClassName(s)} · {getSessionTeacherName(s)}
                    </span>
                    <span className="text-sm text-gray-700">{formatSlot(s)}</span>
                    {started && (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                        Đã quá giờ
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-600">
                    {TYPE_LABEL[s.type] ?? "Buổi học"}
                    {creator && ` · Tạo bởi ${creator}`}
                    {s.note && ` · Ghi chú: ${s.note}`}
                  </p>
                  {clash.length > 0 && (
                    <p className="flex items-center gap-1 text-sm text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Trùng giờ với {clash.join(", ")}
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
                    onClick={() => setRejecting(s)}
                    className="border-red-200 text-red-600 hover:bg-red-50"
                  >
                    Từ chối
                  </Button>
                  {!started && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => decide(s, SessionStatus.Approved)}
                      className="bg-blue-600 text-white hover:bg-blue-700"
                    >
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Duyệt"}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {rejecting && (
        <RejectDialog
          session={rejecting}
          busy={busyId === rejecting._id}
          onCancel={() => setRejecting(null)}
          onConfirm={(reason) => decide(rejecting, SessionStatus.Cancelled, reason)}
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
  session: Session;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason?: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
      <Card className="w-full max-w-md p-6">
        <h3 className="text-lg font-semibold text-gray-900">Từ chối buổi học</h3>
        <p className="mt-1 text-sm text-gray-600">
          {getSessionClassName(session)} · {formatSlot(session)}. Buổi sẽ chuyển sang &quot;Đã huỷ&quot;.
        </p>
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
        <p className="mt-1 text-right text-xs text-gray-400">
          {reason.length}/{REASON_MAX}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            Giữ lại
          </Button>
          <Button
            onClick={() => onConfirm(reason.trim() || undefined)}
            disabled={busy}
            className="bg-red-600 text-white hover:bg-red-700"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Từ chối buổi"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

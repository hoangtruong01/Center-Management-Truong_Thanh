import { useEffect, useState } from "react";
import { ArrowRight, CircleCheck, TriangleAlert } from "lucide-react";
import Callout from "@/components/admin/notify/callout";
import { NotifyCallout, useNotifyPreview } from "@/components/admin/notify/notify-preview";
import StudentConflictList from "@/components/pages/student-conflict-list";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { logWarn } from "@/lib/log";
import { formatSlot, type MoveRequest, type PendingSession } from "@/lib/schedule/move-request";
import {
  checkSessionConflict,
  getSessionClassName,
  getSessionTeacherName,
  type StudentConflicts,
} from "@/lib/stores/schedule-store";

interface ApproveMoveDialogProps {
  session: PendingSession;
  move: MoveRequest;
  teacherId?: string;
  classId?: string;
  busy: boolean;
  onClose: () => void;
  onReject: () => void;
  /** `notified`: số người sẽ được báo, không tải được thì trống. */
  onApprove: (notified?: number) => void;
}

/** "Duyệt yêu cầu dời buổi": giờ cũ, giờ mới, trùng lịch và số người sẽ được báo. */
export default function ApproveMoveDialog({
  session,
  move,
  teacherId,
  classId,
  busy,
  onClose,
  onReject,
  onApprove,
}: ApproveMoveDialogProps) {
  const count = useNotifyPreview(`/sessions/${session._id}/notify-preview`);
  const place = [session.room && `Phòng ${session.room}`, session.note && `Lý do: ${session.note}`];

  return (
    <Dialog open onOpenChange={() => !busy && onClose()}>
      <DialogContent>
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Duyệt yêu cầu dời buổi</DialogTitle>
          <DialogDescription className="wrap-break-word text-gray-600">
            {getSessionClassName(session)} · GV {getSessionTeacherName(session)}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          <div className="text-sm">
            <p className="font-semibold text-gray-900">Lịch mới</p>
            <ChangeLine from={formatSlot(move)} to={formatSlot(session)} />
            <p className="mt-1.5 wrap-break-word text-gray-600">{place.filter(Boolean).join(" · ")}</p>
          </div>
          <ConflictNote session={session} teacherId={teacherId} classId={classId} />
          <NotifyCallout after="Duyệt xong" count={count} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="min-h-10" disabled={busy} onClick={onReject}>
            Từ chối
          </Button>
          <Button
            type="button"
            className="min-h-10"
            autoFocus
            aria-disabled={busy}
            onClick={() => !busy && onApprove(count?.total)}
          >
            {busy ? "Đang duyệt..." : "Duyệt và báo lịch mới"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ChangeLine({ from, to }: { from: string; to: string }) {
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
      <span className="sr-only">Từ </span>
      <s className="text-gray-600">{from}</s>
      <Icon icon={ArrowRight} flat className="text-gray-500" />
      <span className="sr-only">sang </span>
      <span className="font-bold text-gray-900">{to}</span>
    </p>
  );
}

interface Conflicts {
  teacher: string[];
  students: StudentConflicts | null;
}

/** Chỉ báo "Không trùng lịch" khi máy chủ vừa trả lời là trống. Phòng học chưa được kiểm ở đây. */
function ConflictNote({
  session,
  teacherId,
  classId,
}: Pick<ApproveMoveDialogProps, "session" | "teacherId" | "classId">) {
  const [conflicts, setConflicts] = useState<Conflicts | null>(null);
  const { _id, startTime, endTime } = session;

  useEffect(() => {
    if (!teacherId || !classId) return;
    let isStale = false;
    checkSessionConflict({ teacherId, classId, startTime, endTime, excludeSessionId: _id }).then(
      (result) => {
        if (isStale) return;
        setConflicts({
          teacher: (result.conflicts ?? []).map(getSessionClassName),
          students: result.studentConflicts ?? null,
        });
      },
      (error: unknown) => logWarn("Không kiểm được trùng lịch:", error),
    );
    return () => {
      isStale = true;
    };
  }, [teacherId, classId, startTime, endTime, _id]);

  if (!conflicts) return null;
  const { teacher, students } = conflicts;
  const hasStudents = !!students && students.total > 0;
  return (
    <>
      {teacher.length > 0 && (
        <Callout tone="amber" icon={TriangleAlert} title={`Giáo viên trùng giờ với ${teacher.join(", ")}`}>
          Cần dời hoặc từ chối.
        </Callout>
      )}
      {hasStudents && (
        <div className="rounded-xl bg-amber-50 px-3.5 py-3">
          <StudentConflictList conflicts={students} note={null} />
        </div>
      )}
      {teacher.length === 0 && !hasStudents && (
        <Callout tone="green" icon={CircleCheck} title="Không trùng lịch">
          Giáo viên và học sinh đều trống giờ này.
        </Callout>
      )}
    </>
  );
}

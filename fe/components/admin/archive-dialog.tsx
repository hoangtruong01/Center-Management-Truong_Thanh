"use client";

/**
 * Hộp xác nhận thay cho nút "Xoá" của người dùng, lớp và buổi học.
 * Hỏi BE trước (GET /:id/delete-check) để ghi đúng việc sẽ xảy ra: lưu trữ hay xoá vĩnh viễn.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Archive, Trash2 } from "lucide-react";
import { toast } from "react-toastify";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import CancelReasonField from "@/components/admin/cancel-reason-field";
import { isValidSkipReason } from "@/lib/schedule/cancelled-slots";
import {
  getDeleteCheck,
  parseArchiveError,
  type ArchivableKind,
  type ClassBrief,
  type DeleteCheck,
  type RemoveResult,
} from "@/lib/services/archive.service";

const TEXT: Record<ArchivableKind, { noun: string; effect: string }> = {
  users: {
    noun: "tài khoản",
    effect:
      "Tài khoản bị khoá và đăng xuất khỏi mọi thiết bị. Dữ liệu học tập và thanh toán được giữ lại.",
  },
  classes: {
    noun: "khóa học",
    effect:
      "Lớp ngừng hoạt động và các buổi sắp tới bị huỷ. Dữ liệu học tập và thanh toán được giữ lại.",
  },
  sessions: {
    noun: "buổi học",
    effect: "Buổi học bị huỷ và rời khỏi danh sách. Dữ liệu điểm danh được giữ lại.",
  },
};

interface ArchiveDialogProps {
  kind: ArchivableKind;
  id: string;
  name: string;
  /** Gọi DELETE và cập nhật danh sách; ném nguyên lỗi của API. */
  onRemove: (id: string) => Promise<RemoveResult>;
  /** Buổi trong lịch cố định, chưa diễn ra: mở luồng báo nghỉ. */
  onSkip?: () => void;
  /** Buổi trong lịch cố định đã qua hoặc đã điểm danh: chuyển thành nghỉ. Không truyền khi buổi đã nghỉ. */
  onCancelSession?: (reason: string) => Promise<void>;
  /** Đã lưu trữ hoặc xoá xong. */
  onDone: () => void;
  onClose: () => void;
}

export default function ArchiveDialog({
  kind,
  id,
  name,
  onRemove,
  onSkip,
  onCancelSession,
  onDone,
  onClose,
}: ArchiveDialogProps) {
  const { noun, effect } = TEXT[kind];
  const [check, setCheck] = useState<DeleteCheck | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockingClasses, setBlockingClasses] = useState<ClassBrief[]>([]);
  const [inFixedSchedule, setInFixedSchedule] = useState(false);
  const [reason, setReason] = useState("");
  const [isRemoving, setIsRemoving] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(
    () =>
      getDeleteCheck(kind, id).then(
        (result) => {
          setCheck(result);
          setBlockingClasses(result.activeClasses);
          setInFixedSchedule(result.blockedBy === "FIXED_SCHEDULE");
        },
        (err: unknown) => {
          setCheckFailed(true);
          setError(parseArchiveError(err).message);
        },
      ),
    [kind, id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const opener = document.activeElement;
    cancelRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  const close = useCallback(() => {
    if (!isRemoving) onClose();
  }, [isRemoving, onClose]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [close]);

  const retry = () => {
    setCheckFailed(false);
    setError(null);
    void load();
  };

  const confirmRemove = async () => {
    setIsRemoving(true);
    setError(null);
    try {
      const result = await onRemove(id);
      toast.success("archived" in result ? `Đã lưu trữ ${noun}` : `Đã xoá vĩnh viễn ${noun}`);
      onDone();
    } catch (err) {
      const parsed = parseArchiveError(err);
      setError(parsed.inFixedSchedule ? null : parsed.message);
      setBlockingClasses(parsed.classes);
      setInFixedSchedule(parsed.inFixedSchedule);
      setIsRemoving(false);
    }
  };

  const confirmCancel = async () => {
    if (!onCancelSession) return;
    setIsRemoving(true);
    setError(null);
    try {
      await onCancelSession(reason.trim());
      onDone();
    } catch (err) {
      setError(parseArchiveError(err).message);
      setIsRemoving(false);
    }
  };

  const isArchive = check?.mode === "archive";
  const action = isArchive ? "Lưu trữ" : "Xoá vĩnh viễn";
  const hasClasses = blockingClasses.length > 0;
  const isBlocked = hasClasses || inFixedSchedule;
  const attendanceCount = check?.attendanceCount ?? 0;
  const canSkip = inFixedSchedule && !!onSkip && attendanceCount === 0;
  const canCancel = inFixedSchedule && !canSkip && !!onCancelSession;
  const Icon = isArchive ? Archive : Trash2;
  let title = "Đang kiểm tra…";
  if (inFixedSchedule) title = `Chưa thể xoá ${noun}`;
  else if (hasClasses) title = `Chưa thể lưu trữ ${noun}`;
  else if (check) title = `${action} ${noun}`;
  else if (checkFailed) title = "Chưa kiểm tra được";

  return createPortal(
    // Sự kiện click của portal vẫn nổi lên component cha, chặn lại để không đóng nhầm hộp phía sau.
    <div onClick={(e) => e.stopPropagation()}>
      <Dialog open onOpenChange={close}>
        <DialogContent
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="archive-dialog-title"
          aria-describedby="archive-dialog-body"
          className="mx-4 max-w-md max-h-[90vh] overflow-y-auto"
        >
          <DialogHeader className="pr-8">
            <DialogTitle id="archive-dialog-title" className="leading-snug">
              {title}
            </DialogTitle>
          </DialogHeader>

          <div id="archive-dialog-body" aria-live="polite" className="mt-3 space-y-3 text-sm">
            <p className="font-medium text-gray-900 wrap-break-word">{name}</p>

            {check && !isBlocked && (
              <p className="text-gray-700">
                {isArchive
                  ? effect
                  : `Chưa có dữ liệu nào gắn với ${noun} này. Xoá rồi thì không khôi phục được.`}
              </p>
            )}

            {!isBlocked && check?.warnings.includes("HAS_ATTENDANCE") && (
              <Warning>
                {check.attendanceCount} lượt điểm danh của buổi này sẽ không còn được tính.
              </Warning>
            )}
            {check?.warnings.includes("HAS_UNPAID_REQUESTS") && (
              <Warning>Học sinh còn khoản học phí chưa đóng.</Warning>
            )}

            {inFixedSchedule && (
              <p className="text-gray-700">
                Buổi này thuộc lịch cố định của lớp.{" "}
                {canSkip &&
                  "Hãy dùng Cho nghỉ để báo nghỉ; học sinh, phụ huynh và giáo viên sẽ nhận thông báo."}
                {canCancel && "Nếu buổi này không học hoặc điểm danh nhầm, hãy chuyển thành nghỉ."}
                {!canSkip && !canCancel && "Buổi này đang nghỉ."}
              </p>
            )}
            {canCancel && attendanceCount > 0 && (
              <Warning>
                {attendanceCount} lượt điểm danh của buổi này sẽ thôi được tính. Khôi phục buổi thì
                được tính lại.
              </Warning>
            )}
            {canCancel && (
              <CancelReasonField value={reason} onChange={setReason} disabled={isRemoving} />
            )}

            {hasClasses && (
              <Warning>
                <p>
                  Giáo viên đang dạy {blockingClasses.length} lớp. Hãy đổi giáo viên cho các lớp
                  này trước:
                </p>
                <ul className="mt-1 list-disc pl-5">
                  {blockingClasses.map((c) => (
                    <li key={c._id}>{c.name}</li>
                  ))}
                </ul>
              </Warning>
            )}

            {error && (!isBlocked || canCancel) && (
              <p role="alert" className="text-red-700">
                {error}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:space-x-0">
            <Button ref={cancelRef} type="button" variant="outline" onClick={close} disabled={isRemoving}>
              {isBlocked ? "Đóng" : "Giữ lại"}
            </Button>
            {canSkip && (
              <Button type="button" onClick={onSkip}>
                Cho nghỉ
              </Button>
            )}
            {canCancel && (
              <Button
                type="button"
                onClick={confirmCancel}
                disabled={isRemoving || !isValidSkipReason(reason)}
                className="bg-amber-700 text-white hover:bg-amber-800"
              >
                {isRemoving ? "Đang xử lý…" : "Chuyển thành nghỉ"}
              </Button>
            )}
            {checkFailed ? (
              <Button type="button" onClick={retry}>
                Thử lại
              </Button>
            ) : (
              !isBlocked && (
                <Button
                  type="button"
                  onClick={confirmRemove}
                  disabled={!check || isRemoving}
                  className={
                    isArchive
                      ? "bg-amber-700 text-white hover:bg-amber-800"
                      : "bg-red-600 text-white hover:bg-red-700"
                  }
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {isRemoving ? "Đang xử lý…" : check ? action : "Đang kiểm tra…"}
                </Button>
              )
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>,
    document.body,
  );
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2 rounded-lg bg-amber-50 p-3 text-amber-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

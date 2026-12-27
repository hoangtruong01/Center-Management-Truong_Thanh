"use client";

import { useCallback, useEffect, useState } from "react";
import TeacherSelect from "@/components/admin/archive/teacher-select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useModalFocus } from "@/components/ui/use-modal-focus";
import { apiErrorCode } from "@/lib/api";
import type { ArchivedItem } from "@/lib/archived-items";
import {
  changeClassTeacher,
  parseArchiveError,
  restoreRecord,
  type ArchivableKind,
} from "@/lib/services/archive.service";

const TEXT: Record<ArchivableKind, { noun: string; effect: string }> = {
  users: {
    noun: "tài khoản",
    effect:
      "Tài khoản mở khoá và đăng nhập lại được bằng mật khẩu cũ. Học sinh vẫn thuộc các lớp trước đó.",
  },
  classes: {
    noun: "lớp học",
    effect:
      "Lớp trở lại trạng thái trước khi lưu trữ. Các buổi đã bị huỷ lúc lưu trữ không tự mở lại, hãy xếp lại lịch nếu cần.",
  },
  sessions: {
    noun: "buổi học",
    effect:
      "Buổi học trở lại trạng thái trước khi lưu trữ. Điểm danh của buổi được tính lại.",
  },
};

interface RestoreDialogProps {
  kind: ArchivableKind;
  item: ArchivedItem;
  /** Đã khôi phục (hoặc người khác vừa khôi phục), kèm câu báo. */
  onDone: (message: string) => void;
  onClose: () => void;
}

export default function RestoreDialog({ kind, item, onDone, onClose }: RestoreDialogProps) {
  const { noun, effect } = TEXT[kind];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Giáo viên của lớp đã bị khoá hoặc lưu trữ: phải đổi người khác mới khôi phục được. */
  const [needsTeacher, setNeedsTeacher] = useState(false);
  const [teacherId, setTeacherId] = useState("");

  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);
  const closeButton = useModalFocus(close);

  // Báo lỗi thì nút "Khôi phục" đang đứng biến mất: đưa bàn phím về nút "Đóng".
  useEffect(() => {
    if (error) closeButton.current?.focus();
  }, [error, closeButton]);

  const restore = async () => {
    setBusy(true);
    setError(null);
    try {
      if (needsTeacher) await changeClassTeacher(item._id, teacherId);
      await restoreRecord(kind, item._id);
      onDone(`Đã ${needsTeacher ? "đổi giáo viên và " : ""}khôi phục ${item.name}.`);
    } catch (err) {
      const code = apiErrorCode(err);
      if (code === "NOT_ARCHIVED") {
        onDone(`${item.name} đã được khôi phục trước đó.`);
        return;
      }
      if (code === "CLASS_TEACHER_UNAVAILABLE") setNeedsTeacher(true);
      setError(parseArchiveError(err).message);
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent
        role="dialog"
        aria-modal="true"
        aria-labelledby="restore-dialog-title"
        className="mx-4 max-h-[90vh] max-w-md overflow-y-auto"
      >
        <DialogHeader className="pr-8 text-left">
          <DialogTitle id="restore-dialog-title" className="leading-snug">
            {error || needsTeacher ? "Chưa khôi phục được" : `Khôi phục ${noun}?`}
          </DialogTitle>
        </DialogHeader>

        <div className="mt-2 space-y-3 text-sm text-gray-900">
          <p className="wrap-break-word">
            <strong>{item.name}</strong>
            <br />
            <span className="text-[13px] text-gray-600">{item.detail}</span>
          </p>
          {error && (
            <p role="alert" className="wrap-break-word rounded-lg bg-amber-50 px-3.5 py-2.5 text-amber-900">
              {error}
            </p>
          )}
          {needsTeacher ? (
            <TeacherSelect
              branchId={item.branchId}
              value={teacherId}
              onChange={setTeacherId}
              disabled={busy}
            />
          ) : (
            !error && <p>{effect}</p>
          )}
        </div>

        <DialogFooter className="gap-2 sm:space-x-0">
          <Button
            ref={closeButton}
            type="button"
            variant="outline"
            className="min-h-10"
            onClick={close}
            disabled={busy}
          >
            {error || needsTeacher ? "Đóng" : "Để sau"}
          </Button>
          {(needsTeacher || !error) && (
            <Button
              type="button"
              className="min-h-10"
              onClick={() => void restore()}
              disabled={busy || (needsTeacher && !teacherId)}
            >
              {busy ? "Đang khôi phục..." : needsTeacher ? "Đổi giáo viên và khôi phục" : "Khôi phục"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

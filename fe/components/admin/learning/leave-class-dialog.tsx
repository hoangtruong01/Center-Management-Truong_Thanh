"use client";

import { useState } from "react";
import { DateField, LEARNING_DIALOG, LearningFooter, LearningHeader } from "@/components/admin/learning/dialog-parts";
import UnpaidCharges, { LeaveErrorNote, ReasonFields } from "@/components/admin/learning/unpaid-charges";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { isDateKey, toLocalDateString } from "@/lib/date";
import {
  classLeavePath,
  leaveClass,
  removeFromClass,
  type ClassLeavePreview,
  type LeaveReason,
} from "@/lib/learning/api";
import { choicesOf } from "@/lib/learning/text";
import { useLeaveForm } from "@/lib/learning/use-leave-form";
import { useGet } from "@/lib/paging/use-get";

interface LeaveClassDialogProps {
  classId: string;
  className: string;
  student: { _id: string; name: string };
  onDone: () => void;
  onClose: () => void;
}

/** Cho một em rời lớp: ngày, lý do và cách xử lý các khoản chưa đóng. */
export default function LeaveClassDialog({ classId, className, student, onDone, onClose }: LeaveClassDialogProps) {
  const today = toLocalDateString();
  const [leftAt, setLeftAt] = useState(today);
  const isDateOk = isDateKey(leftAt) && leftAt <= today;
  /** Ngày đang gõ dở thì giữ số tiền của ngày hợp lệ gần nhất. */
  const [previewDate, setPreviewDate] = useState(today);
  const preview = useGet<ClassLeavePreview>(classLeavePath(classId, student._id), { leftAt: previewDate });
  const form = useLeaveForm(preview.retry);
  const { data, loading, noRoute } = preview;
  const isReady = noRoute || (!!data && !loading && !preview.error && !data.blocked && isDateOk);

  const close = () => {
    if (!form.isSending) onClose();
  };

  const submit = async () => {
    if (!isReady) return;
    if (!noRoute && !form.checkReason()) return;
    const done = await form.send(() =>
      noRoute
        ? removeFromClass(classId, student._id)
        : leaveClass(classId, student._id, {
            leftAt,
            reason: form.reason as LeaveReason,
            ...form.reasonInput(),
            charges: choicesOf(data?.unpaid ?? [], form.chosen),
          }),
    );
    if (done) onDone();
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className={LEARNING_DIALOG}>
        <LearningHeader title={`Cho ${student.name} rời lớp?`} detail={className} />
        <div className="mt-4 space-y-4">
          <LeaveErrorNote error={form.error} />
          {noRoute ? (
            <p className="text-sm text-gray-700">Học sinh sẽ không còn xem được lịch học của lớp này.</p>
          ) : (
            <>
              <DateField
                label="Ngày rời lớp"
                value={leftAt}
                max={today}
                disabled={form.isSending}
                onChange={(value) => {
                  setLeftAt(value);
                  if (isDateKey(value) && value <= today) setPreviewDate(value);
                }}
              />
              {!isDateOk && (
                <p role="alert" className="text-sm text-red-700">
                  Chọn ngày rời lớp, không sau hôm nay.
                </p>
              )}
              <ReasonFields form={form} />
              <UnpaidCharges
                groups={data ? [{ classId, unpaid: data.unpaid }] : undefined}
                loading={loading}
                loadError={preview.error}
                onRetry={preview.retry}
                form={form}
              />
              <p className="text-sm text-gray-600">
                Điểm và chuyên cần đến ngày rời lớp vẫn xem lại được. Tiền đã đóng giữ nguyên.
              </p>
            </>
          )}
        </div>
        <LearningFooter>
          <Button type="button" variant="outline" className="min-h-10" onClick={close} disabled={form.isSending}>
            Quay lại
          </Button>
          <Button type="button" className="min-h-10" onClick={submit} disabled={!isReady || form.isSending}>
            {form.isSending ? "Đang lưu..." : "Cho rời lớp"}
          </Button>
        </LearningFooter>
      </DialogContent>
    </Dialog>
  );
}

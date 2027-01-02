"use client";

import { useState } from "react";
import { DateField, LEARNING_DIALOG, LearningFooter, LearningHeader } from "@/components/admin/learning/dialog-parts";
import RadioList from "@/components/admin/learning/radio-list";
import UnpaidCharges, { LeaveErrorNote, ReasonFields } from "@/components/admin/learning/unpaid-charges";
import { Note } from "@/components/admin/scholarships/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { isDateKey, toLocalDateString } from "@/lib/date";
import { changeLearningStatus, userLeavePath, type LearningState, type UserLeavePreview } from "@/lib/learning/api";
import { choicesOf } from "@/lib/learning/text";
import { useLeaveForm } from "@/lib/learning/use-leave-form";
import { useGet } from "@/lib/paging/use-get";

type NextStatus = "paused" | "left" | "graduated";

const OPTIONS: { value: NextStatus; label: string; detail: string }[] = [
  { value: "paused", label: "Bảo lưu", detail: "Tạm dừng, có ngày hẹn quay lại." },
  { value: "left", label: "Nghỉ học", detail: "Dừng hẳn. Tài khoản vẫn đăng nhập được để xem lại." },
  { value: "graduated", label: "Hoàn thành", detail: "Đã học xong khóa." },
];
const SUBMIT: Record<NextStatus, string> = {
  paused: "Cho bảo lưu",
  left: "Xác nhận nghỉ học",
  graduated: "Đánh dấu hoàn thành",
};

interface ChangeStatusDialogProps {
  student: { _id: string; name: string; studentCode?: string };
  onDone: (state: LearningState) => void;
  onClose: () => void;
}

/** Bảo lưu, nghỉ học hoặc hoàn thành: em rời mọi lớp đang học. */
export default function ChangeStatusDialog({ student, onDone, onClose }: ChangeStatusDialogProps) {
  const today = toLocalDateString();
  const [status, setStatus] = useState<NextStatus>("paused");
  const [effectiveAt, setEffectiveAt] = useState(today);
  const [expectedReturnAt, setExpectedReturnAt] = useState("");
  const [returnMissing, setReturnMissing] = useState(false);
  const isDateOk = isDateKey(effectiveAt) && effectiveAt <= today;
  const isReturnOk = isDateKey(expectedReturnAt) && expectedReturnAt > effectiveAt;
  const [previewDate, setPreviewDate] = useState(today);
  const preview = useGet<UserLeavePreview>(userLeavePath(student._id), { leftAt: previewDate });
  const form = useLeaveForm({ reloadPreview: preview.retry });
  const { data, loading } = preview;
  const isDateRefused = preview.code === "LEAVE_DATE_INVALID";
  const isReady = !!data && !loading && !preview.error && !data.blocked && isDateOk;
  const classNames = data?.classes.map(({ className }) => className).join(", ");

  const close = () => {
    if (!form.isSending) onClose();
  };

  const submit = async () => {
    if (!isReady) return;
    const isReasonOk = status === "graduated" || form.checkReason();
    const isReturnMissing = status === "paused" && !isReturnOk;
    setReturnMissing(isReturnMissing);
    if (!isReasonOk || isReturnMissing) return;
    const done = await form.send(() =>
      changeLearningStatus(student._id, {
        status,
        effectiveAt,
        ...(status === "paused" && { expectedReturnAt }),
        ...(status !== "graduated" && form.reasonInput()),
        charges: choicesOf(
          data.classes.flatMap(({ unpaid }) => unpaid),
          form.chosen,
        ),
      }),
    );
    if (done) {
      onDone({
        learningStatus: status,
        learningStatusAt: effectiveAt,
        expectedReturnAt: status === "paused" ? expectedReturnAt : null,
      });
    }
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className={LEARNING_DIALOG}>
        <LearningHeader
          title="Đổi trạng thái học"
          detail={[student.name, student.studentCode].filter(Boolean).join(" · ")}
        />
        <div className="mt-4 space-y-4">
          <LeaveErrorNote form={form} />
          <RadioList
            label="Trạng thái mới"
            options={OPTIONS}
            value={status}
            disabled={form.isSending}
            onChange={(value) => {
              setStatus(value);
              setReturnMissing(false);
            }}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <DateField
              label="Từ ngày"
              value={effectiveAt}
              max={today}
              disabled={form.isSending}
              error={
                isDateOk
                  ? form.dateError || (isDateRefused ? (preview.error ?? "") : "")
                  : "Chọn ngày bắt đầu, không sau hôm nay."
              }
              onChange={(value) => {
                setEffectiveAt(value);
                form.clearDateError();
                if (isDateKey(value) && value <= today) setPreviewDate(value);
              }}
            />
            {status === "paused" && (
              <DateField
                label="Hẹn quay lại"
                value={expectedReturnAt}
                min={effectiveAt}
                disabled={form.isSending}
                error={returnMissing ? "Chọn ngày hẹn quay lại, sau ngày bắt đầu bảo lưu." : ""}
                onChange={(value) => {
                  setExpectedReturnAt(value);
                  setReturnMissing(false);
                }}
              />
            )}
          </div>
          {status !== "graduated" && <ReasonFields form={form} />}
          {classNames && (
            <Note tone="warn">
              <b className="wrap-break-word">Em sẽ rời lớp {classNames}.</b>{" "}
              {status === "paused"
                ? "Trung tâm không giữ chỗ. Khi em quay lại, chọn lớp còn chỗ."
                : "Giáo viên không còn thấy em trong danh sách điểm danh mới."}
            </Note>
          )}
          {!isDateRefused && (
            <UnpaidCharges
              groups={data?.classes}
              loading={loading}
              loadError={preview.error}
              onRetry={preview.retry}
              form={form}
            />
          )}
        </div>
        <LearningFooter>
          <Button type="button" variant="outline" className="min-h-10" onClick={close} disabled={form.isSending}>
            Quay lại
          </Button>
          <Button type="button" className="min-h-10" onClick={submit} disabled={!isReady || form.isSending}>
            {form.isSending ? "Đang lưu..." : SUBMIT[status]}
          </Button>
        </LearningFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useId, useState, type FormEvent } from "react";
import { scrollToError } from "@/components/admin/learning/dialog-parts";
import { FIELD, LABEL } from "@/components/admin/scholarships/parts";
import { Button } from "@/components/ui/button";
import { MESSAGE_MAX, saveMaintenance } from "@/lib/admin/maintenance";
import type { useMaintenanceDraft } from "@/lib/admin/maintenance-draft";
import { errorText } from "@/lib/approvals/requests";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";

/** "Nội dung mọi người sẽ thấy": lời nhắn và giờ dự kiến xong. */
export default function ContentForm({ draft }: { draft: ReturnType<typeof useMaintenanceDraft> }) {
  const { fields, errors, change, read } = draft;
  const [isSaving, setIsSaving] = useState(false);
  const id = useId();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const content = read();
    if (!content) return;
    setIsSaving(true);
    try {
      await saveMaintenance(content);
      notify.success("Đã lưu nội dung");
    } catch (error) {
      notify.error(errorText(error, "Chưa lưu được nội dung. Vui lòng thử lại."));
    } finally {
      setIsSaving(false);
    }
  };

  const endError = errors.end && { "aria-invalid": true, "aria-describedby": `${id}-end` };
  return (
    <form
      noValidate
      onSubmit={save}
      aria-labelledby={`${id}-title`}
      className="space-y-3.5 rounded-[20px] bg-white p-4 lg:p-5"
    >
      <h2 id={`${id}-title`} className="text-[17px] font-extrabold text-gray-900">
        Nội dung mọi người sẽ thấy
      </h2>
      <div>
        <label className={LABEL}>
          Lời nhắn
          <textarea
            rows={3}
            maxLength={MESSAGE_MAX}
            value={fields.message}
            onChange={(e) => change({ message: e.target.value })}
            className={cn(FIELD, "mt-1 min-h-20")}
            {...(errors.message && { "aria-invalid": true, "aria-describedby": `${id}-message` })}
          />
        </label>
        {errors.message && <FieldError id={`${id}-message`}>{errors.message}</FieldError>}
      </div>
      <div role="group" aria-labelledby={`${id}-label`}>
        <span id={`${id}-label`} className={LABEL}>
          Dự kiến xong lúc
        </span>
        <div className="mt-1 flex flex-wrap gap-2">
          <input
            type="date"
            aria-label="Ngày dự kiến xong"
            value={fields.date}
            onChange={(e) => change({ date: e.target.value })}
            className={cn(FIELD, "w-40")}
            {...endError}
          />
          <input
            type="time"
            aria-label="Giờ dự kiến xong"
            value={fields.time}
            onChange={(e) => change({ time: e.target.value })}
            className={cn(FIELD, "w-32")}
            {...endError}
          />
        </div>
        {errors.end && <FieldError id={`${id}-end`}>{errors.end}</FieldError>}
      </div>
      <p className="text-[13px] text-gray-600">
        Giờ này chỉ để mọi người biết. Hệ thống không tự mở lại, admin phải bấm Tắt bảo trì.
      </p>
      <Button type="submit" variant="outline" className="min-h-10" aria-disabled={isSaving}>
        {isSaving ? "Đang lưu..." : "Lưu nội dung"}
      </Button>
    </form>
  );
}

function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p ref={scrollToError} id={id} role="alert" className="mt-1.5 text-sm text-red-700">
      {children}
    </p>
  );
}

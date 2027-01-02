import { useId, useState, type FormEvent } from "react";
import { Send } from "lucide-react";
import RecipientFields from "@/components/admin/announcements/recipient-fields";
import ChoiceButtons from "@/components/admin/learning/choice-buttons";
import { LEARNING_DIALOG, LearningFooter, scrollToError } from "@/components/admin/learning/dialog-parts";
import { FIELD, FormError, LABEL, useFormError } from "@/components/admin/scholarships/parts";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import {
  audienceUrl,
  blankIn,
  BODY_MAX,
  TEMPLATES,
  TITLE_MAX,
  useSend,
  type Target,
  type TemplateId,
} from "@/lib/admin/announcements";
import { apiErrorCode } from "@/lib/api";
import { errorText } from "@/lib/approvals/requests";
import { notify } from "@/lib/notify";
import { useOptionalGet } from "@/lib/paging/use-optional-get";
import { cn } from "@/lib/utils";

const MSG_NO_RECIPIENTS = "Không có ai trong nhóm và phạm vi đã chọn.";

const templateOf = (id: TemplateId) => TEMPLATES.find(({ value }) => value === id)!;

/** Câu báo của một ô: để trống, hoặc còn chỗ trong ngoặc vuông của mẫu. */
function problemOf(text: string, whenEmpty: string): string | undefined {
  if (!text.trim()) return whenEmpty;
  const blank = blankIn(text);
  return blank && `Thay ${blank} bằng nội dung thật`;
}

export default function ComposeDialog({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const [template, setTemplate] = useState<TemplateId>("holiday");
  const [title, setTitle] = useState<string>(templateOf("holiday").title);
  const [body, setBody] = useState<string>(templateOf("holiday").body);
  const [target, setTarget] = useState<Target>({
    roles: ["teacher", "student", "parent"],
    scope: "all",
    branchId: "",
    classId: "",
  });
  const [errors, setErrors] = useState<{ title?: string; body?: string }>({});
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useFormError();
  const confirm = useConfirm();
  const send = useSend();
  const id = useId();

  const url = audienceUrl(target);
  const audience = useOptionalGet<{ total: number }>(url);
  const total = audience.data?.total;

  const isEdited = title !== templateOf(template).title || body !== templateOf(template).body;

  const pickTemplate = async (next: TemplateId) => {
    if (next === template && !isEdited) return;
    const agreed =
      !isEdited ||
      !(title.trim() || body.trim()) ||
      (await confirm({
        title: "Thay nội dung đang soạn?",
        description: "Tiêu đề và nội dung bạn đã sửa sẽ được thay bằng mẫu mới.",
        confirmLabel: "Thay nội dung",
      }));
    if (!agreed) return;
    setTemplate(next);
    setTitle(templateOf(next).title);
    setBody(templateOf(next).body);
    setErrors({});
  };

  const close = async () => {
    if (isSending) return;
    const agreed =
      !isEdited ||
      (await confirm({
        title: "Bỏ thông báo đang soạn?",
        description: "Nội dung chưa gửi sẽ mất.",
        confirmLabel: "Bỏ",
        cancelLabel: "Soạn tiếp",
        danger: true,
      }));
    if (agreed) onClose();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSending || !url || total === 0) return;
    const found = { title: problemOf(title, "Nhập tiêu đề"), body: problemOf(body, "Nhập nội dung") };
    setErrors(found);
    if (found.title || found.body) return;
    setIsSending(true);
    setError("");
    try {
      const { recipientCount } = await send(title.trim(), body.trim(), target);
      notify.success(`Đã gửi cho ${recipientCount} người`);
      onSent();
    } catch (err) {
      setError(
        apiErrorCode(err) === "NO_RECIPIENTS"
          ? MSG_NO_RECIPIENTS
          : errorText(err, "Chưa gửi được thông báo. Bấm gửi lại, người đã nhận sẽ không nhận trùng."),
      );
      setIsSending(false);
    }
  };

  const invalid = (name: "title" | "body") =>
    errors[name] && { "aria-invalid": true, "aria-describedby": `${id}-${name}` };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className={LEARNING_DIALOG}>
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Soạn thông báo</DialogTitle>
        </DialogHeader>
        <form noValidate onSubmit={submit} className="mt-4 space-y-4">
          <FormError error={error} />
          <div>
            <p aria-hidden className={cn(LABEL, "mb-2")}>
              Mẫu có sẵn
            </p>
            <ChoiceButtons
              label="Mẫu có sẵn"
              options={TEMPLATES}
              value={template}
              disabled={isSending}
              onChange={pickTemplate}
            />
          </div>
          <div>
            <label className={LABEL}>
              Tiêu đề <span className="text-red-600">*</span>
              <input
                type="text"
                value={title}
                maxLength={TITLE_MAX}
                disabled={isSending}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setErrors((old) => ({ ...old, title: undefined }));
                }}
                className={cn(FIELD, "mt-1")}
                {...invalid("title")}
              />
            </label>
            {errors.title && <FieldError id={`${id}-title`}>{errors.title}</FieldError>}
          </div>
          <div>
            <label className={LABEL}>
              Nội dung <span className="text-red-600">*</span>
              <textarea
                rows={5}
                value={body}
                maxLength={BODY_MAX}
                disabled={isSending}
                onChange={(e) => {
                  setBody(e.target.value);
                  setErrors((old) => ({ ...old, body: undefined }));
                }}
                className={cn(FIELD, "mt-1")}
                {...invalid("body")}
              />
            </label>
            {errors.body && <FieldError id={`${id}-body`}>{errors.body}</FieldError>}
          </div>
          <RecipientFields target={target} disabled={isSending} onChange={setTarget} />
          {total === 0 && (
            <p role="status" className="text-sm text-amber-800">
              {MSG_NO_RECIPIENTS}
            </p>
          )}
          <LearningFooter>
            <Button type="button" variant="outline" className="min-h-10" disabled={isSending} onClick={close}>
              Hủy
            </Button>
            <Button type="submit" className="min-h-10" disabled={!url || total === 0} aria-disabled={isSending}>
              <Icon icon={Send} flat />
              {isSending ? "Đang gửi..." : total === undefined ? "Gửi thông báo" : `Gửi cho ${total} người`}
            </Button>
          </LearningFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p ref={scrollToError} id={id} role="alert" className="mt-1.5 text-sm text-red-700">
      {children}
    </p>
  );
}

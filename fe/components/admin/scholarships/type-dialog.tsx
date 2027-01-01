"use client";

import { useRef, useState, type FormEvent } from "react";
import { FIELD, FormError, LABEL, LevelField, useFormError } from "@/components/admin/scholarships/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errorText } from "@/lib/approvals/requests";
import { saveType, type ScholarshipType } from "@/lib/scholarships/api";
import { valueError } from "@/lib/scholarships/text";
import { cn } from "@/lib/utils";

const NAME_MAX = 60;

interface TypeDialogProps {
  /** null: thêm loại mới. */
  type: ScholarshipType | null;
  onClose: () => void;
  onSaved: () => void;
}

export default function TypeDialog({ type, onClose, onSaved }: TypeDialogProps) {
  const [name, setName] = useState(type?.name ?? "");
  const [level, setLevel] = useState({
    mode: type?.defaultMode ?? ("percent" as const),
    value: type ? String(type.defaultValue) : "",
  });
  const [error, setError] = useFormError();
  const [busy, setBusy] = useState(false);
  const isSending = useRef(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = Number(level.value);
    const wrong = name.trim() ? valueError(level.mode, value) : "Hãy nhập tên loại.";
    setError(wrong);
    if (wrong || isSending.current) return;
    isSending.current = true;
    setBusy(true);
    try {
      await saveType(type?._id ?? null, { name: name.trim(), defaultMode: level.mode, defaultValue: value });
      onSaved();
    } catch (e) {
      setError(errorText(e, "Chưa lưu được loại học bổng. Vui lòng thử lại."));
    } finally {
      isSending.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={() => !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>{type ? "Sửa loại học bổng" : "Thêm loại học bổng"}</DialogTitle>
        </DialogHeader>
        <form noValidate className="mt-4 space-y-3" onSubmit={submit}>
          <FormError error={error} />
          <label className={LABEL}>
            Tên loại
            <input
              autoFocus
              value={name}
              maxLength={NAME_MAX}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
              className={cn(FIELD, "mt-1")}
            />
          </label>
          <LevelField
            label="Mức mặc định"
            {...level}
            disabled={busy}
            onChange={(change) => setLevel((old) => ({ ...old, ...change }))}
          />
          <p className="text-[13px] text-gray-600">Đổi mức mặc định không làm đổi học bổng đã cấp.</p>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-10" disabled={busy} onClick={onClose}>
              Hủy
            </Button>
            <Button type="submit" className="min-h-10" disabled={busy}>
              {busy ? "Đang lưu..." : "Lưu"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

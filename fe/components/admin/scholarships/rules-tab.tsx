"use client";

import { useRef, useState, type FormEvent } from "react";
import { FIELD, FormError, LABEL, Note, Pill, useFormError } from "@/components/admin/scholarships/parts";
import type { Outcome } from "@/components/admin/scholarships/scholarships-view";
import TypeDialog from "@/components/admin/scholarships/type-dialog";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/approvals/requests";
import { notify } from "@/lib/notify";
import type { useGet } from "@/lib/paging/use-get";
import {
  saveCapRule,
  setTypeActive,
  type CapPolicy,
  type ScholarshipSettings,
  type ScholarshipType,
} from "@/lib/scholarships/api";
import { levelText } from "@/lib/scholarships/text";
import { cn } from "@/lib/utils";

const CARD = "rounded-[20px] bg-white p-4 text-sm text-gray-900 lg:p-5";
const COLUMNS = "lg:grid lg:grid-cols-[1.5fr_1.5fr_1fr_1fr_auto] lg:items-center lg:gap-4";
const LINK =
  "min-h-10 rounded-lg px-2 font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-disabled:opacity-60";

const POLICIES: { value: CapPolicy; label: string }[] = [
  {
    value: "request_exception",
    label: "Tạo khoản thu ở trạng thái chờ, admin duyệt rồi mới gửi phụ huynh",
  },
  { value: "block", label: "Không cho tạo khoản thu" },
];

interface RulesTabProps {
  settings: ReturnType<typeof useGet<ScholarshipSettings>>;
  onDone: (outcome: Outcome) => void;
}

export default function RulesTab({ settings: { data, error, retry }, onDone }: RulesTabProps) {
  if (error) {
    return (
      <Note tone="error" className="flex flex-wrap items-center gap-3">
        {error}
        <Button variant="outline" className="min-h-10 bg-white" onClick={retry}>
          Thử lại
        </Button>
      </Note>
    );
  }
  if (!data) {
    return (
      <p role="status" className="py-8 text-center text-gray-600">
        Đang tải...
      </p>
    );
  }
  const { types, scholarshipCapPercent, capExceedPolicy } = data;
  return (
    <div className="space-y-4">
      <Types types={types} onDone={onDone} />
      {/* Quy tắc vừa đổi ở nơi khác thì ô nhập theo số mới. */}
      <CapForm key={`${scholarshipCapPercent}-${capExceedPolicy}`} saved={data} onDone={onDone} />
    </div>
  );
}

function Types({ types, onDone }: { types: ScholarshipType[]; onDone: RulesTabProps["onDone"] }) {
  /** "new": đang thêm loại mới. */
  const [editing, setEditing] = useState<ScholarshipType | "new" | null>(null);
  const [busyId, setBusyId] = useState("");

  const toggle = async ({ _id, name, active }: ScholarshipType) => {
    if (busyId) return;
    setBusyId(_id);
    try {
      await setTypeActive(_id, !active);
      onDone({ text: active ? `Đã ngừng loại ${name}.` : `Đã dùng lại loại ${name}.` });
    } catch (e) {
      notify.error(errorText(e, "Chưa đổi được trạng thái. Vui lòng thử lại."));
    } finally {
      setBusyId("");
    }
  };

  return (
    <section aria-labelledby="types-title" className={CARD}>
      <h2 id="types-title" className="text-base font-bold">
        Loại học bổng
      </h2>
      <p className="mt-1 text-gray-600">
        Ngừng một loại thì không cấp mới được nữa. Học bổng đã cấp vẫn giữ.
      </p>
      <div
        aria-hidden
        className={cn("mt-2 hidden border-b border-gray-200 py-2.5 text-xs font-bold text-gray-600", COLUMNS)}
      >
        <span>Tên loại</span>
        <span>Mức mặc định</span>
        <span>Đang dùng cho</span>
        <span>Trạng thái</span>
        <span className="w-32" />
      </div>
      <ul className="divide-y divide-gray-200">
        {types.map((type) => (
          <li key={type._id} className={cn("space-y-0.5 py-2.5 lg:space-y-0", COLUMNS)}>
            <p className="wrap-break-word min-w-0 font-bold">{type.name}</p>
            <p>
              <span className="lg:hidden">Mức mặc định </span>
              {levelText({ mode: type.defaultMode, value: type.defaultValue })}
            </p>
            <p>
              <span className="lg:hidden">Đang dùng cho </span>
              {type.studentCount.toLocaleString("vi-VN")} học sinh
            </p>
            <p>
              <Pill tone={type.active ? "green" : "gray"}>{type.active ? "Đang dùng" : "Ngừng"}</Pill>
            </p>
            <div className="flex max-lg:-ml-2 lg:w-32 lg:justify-end">
              <button type="button" className={LINK} aria-label={`Sửa loại ${type.name}`} onClick={() => setEditing(type)}>
                Sửa
              </button>
              <button
                type="button"
                className={LINK}
                aria-disabled={busyId === type._id}
                aria-label={`${type.active ? "Ngừng" : "Dùng lại"} loại ${type.name}`}
                onClick={() => toggle(type)}
              >
                {type.active ? "Ngừng" : "Dùng lại"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <Button variant="outline" className="mt-3 min-h-10" onClick={() => setEditing("new")}>
        Thêm loại học bổng
      </Button>
      {editing && (
        <TypeDialog
          type={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onDone({ text: "Đã lưu loại học bổng." });
          }}
        />
      )}
    </section>
  );
}

function CapForm({ saved, onDone }: { saved: ScholarshipSettings; onDone: RulesTabProps["onDone"] }) {
  const [cap, setCap] = useState(String(saved.scholarshipCapPercent));
  const [policy, setPolicy] = useState(saved.capExceedPolicy);
  const [error, setError] = useFormError();
  const [busy, setBusy] = useState(false);
  const isSending = useRef(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const percent = Number(cap);
    const isValid = cap.trim() !== "" && Number.isInteger(percent) && percent >= 0 && percent <= 100;
    setError(isValid ? "" : "Trần học bổng phải là số nguyên từ 0 đến 100.");
    if (!isValid || isSending.current) return;
    isSending.current = true;
    setBusy(true);
    try {
      await saveCapRule({ scholarshipCapPercent: percent, capExceedPolicy: policy });
      onDone({ text: "Đã lưu quy tắc. Áp dụng cho khoản thu tạo từ bây giờ." });
    } catch (e) {
      setError(errorText(e, "Chưa lưu được quy tắc. Vui lòng thử lại."));
    } finally {
      isSending.current = false;
      setBusy(false);
    }
  };

  return (
    <form noValidate aria-labelledby="cap-title" className={CARD} onSubmit={submit}>
      <h2 id="cap-title" className="text-base font-bold">
        Trần học bổng mỗi lớp
      </h2>
      <p className="mt-1 text-gray-600">Tính trên tổng học phí niêm yết của lớp trong một kỳ.</p>
      <FormError error={error} className="mt-3" />
      <label className={cn(LABEL, "mt-3 max-w-44")}>
        Tối đa (%)
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          value={cap}
          disabled={busy}
          onChange={(e) => setCap(e.target.value)}
          className={cn(FIELD, "mt-1")}
        />
      </label>
      <fieldset className="mt-3" disabled={busy}>
        <legend className={LABEL}>Khi lớp vượt trần</legend>
        {POLICIES.map(({ value, label }) => (
          <label key={value} className="flex min-h-9 items-center gap-2.5">
            <input
              type="radio"
              name="policy"
              checked={policy === value}
              onChange={() => setPolicy(value)}
              className="h-4 w-4 shrink-0"
            />
            {label}
          </label>
        ))}
      </fieldset>
      <Button type="submit" className="mt-3 min-h-10" disabled={busy}>
        {busy ? "Đang lưu..." : "Lưu quy tắc"}
      </Button>
    </form>
  );
}

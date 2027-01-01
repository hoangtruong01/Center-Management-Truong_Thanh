"use client";

import { useEffect, useRef, useState } from "react";
import { FIELD, LABEL } from "@/components/admin/scholarships/parts";
import { Button } from "@/components/ui/button";
import { MAX_SEARCH } from "@/lib/paging/url-query";
import { useGet } from "@/lib/paging/use-get";
import type { Page } from "@/lib/paging/use-paged-list";
import { cn } from "@/lib/utils";

const MIN_CHARS = 2;
const MAX_SHOWN = 8;
const SEARCH_DELAY_MS = 300;

export interface PickedStudent {
  _id: string;
  name: string;
  studentCode?: string;
}

const nameOf = ({ name, studentCode }: PickedStudent) => [name, studentCode].filter(Boolean).join(" · ");

/** Tìm rồi chọn một học sinh. Chọn xong thì ô tìm thay bằng tên, bấm "Đổi" để chọn lại. */
export default function StudentPicker({
  value,
  disabled,
  onChange,
}: {
  value: PickedStudent | null;
  disabled?: boolean;
  onChange: (student: PickedStudent | null) => void;
}) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const change = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  // Dòng vừa bấm đã biến mất: đứng ở nút "Đổi" thay cho nó.
  useEffect(() => {
    if (value) change.current?.focus();
  }, [value]);

  if (value) {
    return (
      <div>
        <p className={LABEL}>Học sinh</p>
        <div className="mt-1 flex min-h-10 flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-100 px-3 py-1 text-sm text-gray-900">
          <span className="wrap-break-word min-w-0 font-semibold">{nameOf(value)}</span>
          <button
            ref={change}
            type="button"
            disabled={disabled}
            aria-label={`Đổi học sinh, đang chọn ${nameOf(value)}`}
            onClick={() => onChange(null)}
            className="min-h-8 rounded-md px-2 font-semibold text-blue-700 underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            Đổi
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <label className={LABEL}>
        Học sinh
        <input
          type="search"
          autoFocus
          autoComplete="off"
          value={text}
          maxLength={MAX_SEARCH}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          placeholder="Tìm tên hoặc mã học sinh"
          className={cn(FIELD, "mt-1")}
        />
      </label>
      {q.length >= MIN_CHARS ? (
        <Matches q={q} onPick={onChange} />
      ) : (
        <p className="mt-1 text-[13px] text-gray-600">Gõ ít nhất {MIN_CHARS} ký tự.</p>
      )}
    </div>
  );
}

function Matches({ q, onPick }: { q: string; onPick: (student: PickedStudent) => void }) {
  const { data, error, loading, retry } = useGet<Page<PickedStudent>>("/users", {
    role: "student",
    q,
    page: 1,
    limit: MAX_SHOWN,
  });
  if (error) {
    return (
      <div role="alert" className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-red-700">
        {error}
        <Button type="button" variant="outline" size="sm" className="min-h-9" onClick={retry}>
          Thử lại
        </Button>
      </div>
    );
  }
  if (!data) return <p role="status" className="mt-1.5 text-sm text-gray-600">Đang tìm...</p>;
  return (
    <div aria-busy={loading} className={cn("mt-1.5 text-sm", loading && "opacity-60")}>
      <p role="status" className={data.total > 0 ? "sr-only" : "text-gray-600"}>
        {data.total > 0 ? `Tìm thấy ${data.total} học sinh.` : "Không tìm thấy học sinh."}
      </p>
      {data.total > 0 && (
        <ul className="divide-y divide-gray-200 overflow-hidden rounded-lg border border-gray-200">
          {data.items.map((student) => (
            <li key={student._id}>
              <button
                type="button"
                onClick={() => onPick({ _id: student._id, name: student.name, studentCode: student.studentCode })}
                className="wrap-break-word min-h-10 w-full px-3 py-2 text-left text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
              >
                {nameOf(student)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {data.total > data.items.length && (
        <p className="mt-1 text-[13px] text-gray-600">
          Đang hiện {data.items.length} trong {data.total} học sinh, gõ thêm để thu hẹp.
        </p>
      )}
    </div>
  );
}

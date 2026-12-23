"use client";

/**
 * Cảnh báo HS trùng lịch lớp khác (studentConflicts của POST /sessions/check-conflict).
 * Chỉ để gợi ý, không chặn lưu hay duyệt. Admin có chi tiết buổi trùng; GV chỉ có tên HS.
 */
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { StudentConflicts, StudentConflictSession } from "@/lib/stores/schedule-store";

const VISIBLE = 5;
const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function describeSession(s: StudentConflictSession): string {
  const teacher = s.teacherName ? ` (GV ${s.teacherName})` : "";
  const pending = s.status === "pending" ? " · chờ duyệt" : "";
  return `${s.className || "Lớp khác"}${teacher} ${hhmm(s.startTime)}–${hhmm(s.endTime)}${pending}`;
}

export default function StudentConflictList({
  conflicts,
  note = "Vẫn lưu được. Nên báo phụ huynh hoặc chọn giờ khác.",
  compact = false,
}: {
  conflicts: StudentConflicts;
  /** Dòng gợi ý cuối khối; null để ẩn. */
  note?: string | null;
  /** Màn chờ duyệt: chỉ hiện 1 dòng tóm tắt, bấm "Xem" mới mở danh sách. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(!compact);
  const [showAll, setShowAll] = useState(false);
  if (conflicts.total <= 0 || conflicts.items.length === 0) return null;

  const withDetail = conflicts.items.some((i) => i.sessions !== undefined);
  const visible = showAll ? conflicts.items : conflicts.items.slice(0, VISIBLE);
  const hidden = conflicts.items.length - visible.length;

  return (
    <div className="text-sm text-amber-800">
      <p className="flex items-center gap-1">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>{conflicts.total} học sinh trùng lịch lớp khác</span>
        {compact && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="ml-1 font-medium text-amber-900 underline underline-offset-2"
          >
            {open ? "Ẩn" : "Xem"}
          </button>
        )}
      </p>
      {open && (
        <>
          {withDetail ? (
            <ul className="mt-1 space-y-0.5 pl-5">
              {visible.map((item) => (
                <li key={item.studentId} className="list-disc">
                  <span className="font-medium">{item.studentName || "Học sinh"}</span>
                  {item.sessions && item.sessions.length > 0 && (
                    <> — {item.sessions.map(describeSession).join("; ")}</>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 pl-5">{visible.map((i) => i.studentName || "Học sinh").join(", ")}</p>
          )}
          {hidden > 0 && (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="mt-1 pl-5 font-medium text-amber-900 underline underline-offset-2"
            >
              Và {hidden} học sinh khác · Xem tất cả
            </button>
          )}
          {note && <p className="mt-1 pl-5 text-amber-700">{note}</p>}
        </>
      )}
    </div>
  );
}

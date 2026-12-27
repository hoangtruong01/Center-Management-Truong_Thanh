"use client";

import { useRef, useState, type RefObject } from "react";
import ChildAvatar from "@/components/parent/child-avatar";
import { Button } from "@/components/ui/button";
import {
  classNamesOf,
  countOtherParents,
  fetchArchivedStudents,
  MAX_PARENTS_PER_CHILD,
  searchStudents,
  type StudentBrief,
} from "@/lib/admin-child-links";
import { logError } from "@/lib/log";
import type { Class } from "@/lib/stores/classes-store";
import { useUsersStore } from "@/lib/stores/users-store";

const MIN_CHARS = 2;
const MAX_SHOWN = 20;

interface AddChildProps {
  parentId: string;
  linkedIds: string[];
  classes: Class[];
  busy: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  /** true: đã liên kết, xoá ô tìm để thêm con tiếp theo. */
  onAdd: (student: StudentBrief) => Promise<boolean>;
}

/** Tìm học sinh theo tên hoặc mã rồi gán cho phụ huynh. */
export default function AddChild({ parentId, linkedIds, classes, busy, inputRef, onAdd }: AddChildProps) {
  const { people, fetchPeople } = useUsersStore();
  const [q, setQ] = useState("");
  const [archived, setArchived] = useState<StudentBrief[]>([]);
  const [failed, setFailed] = useState(false);
  const asked = useRef(false);

  const load = () => {
    setFailed(false);
    Promise.all([fetchPeople("student"), fetchPeople("parent")]).catch((error) => {
      setFailed(true);
      logError("Không tải được học sinh và phụ huynh:", error);
    });
    // Học sinh đã lưu trữ không nằm trong danh sách tài khoản: lấy riêng để nói rõ vì sao không gán được.
    if (asked.current) return;
    asked.current = true;
    fetchArchivedStudents()
      .then(setArchived)
      .catch((error) => {
        asked.current = false;
        logError("Không tải được học sinh đã lưu trữ:", error);
      });
  };

  const ready = q.trim().length >= MIN_CHARS;
  // Cần cả hai: phụ huynh để đếm mỗi học sinh đã có mấy người.
  const students = people.parent && people.student;
  const found = ready && students ? searchStudents([...students, ...archived], q) : [];

  const blockedReason = (student: StudentBrief) => {
    if (student.archivedAt) return "đã lưu trữ";
    return countOtherParents(people.parent ?? [], parentId, student) >= MAX_PARENTS_PER_CHILD
      ? `đã có ${MAX_PARENTS_PER_CHILD} phụ huynh`
      : null;
  };

  return (
    <div>
      <label className="block text-sm font-semibold text-gray-900">
        Thêm con
        <input
          ref={inputRef}
          type="search"
          value={q}
          maxLength={100}
          onFocus={load}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tên hoặc mã học sinh"
          className="mt-1 block min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm font-normal text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </label>
      <div className="mt-2 text-sm">
        {!ready && <p className="text-gray-600">Gõ ít nhất {MIN_CHARS} ký tự.</p>}
        {ready && !students && (
          <p role="status" className="text-gray-600">
            {failed ? "Chưa tải được danh sách học sinh. " : "Đang tải danh sách học sinh..."}
            {failed && (
              <button type="button" onClick={load} className="font-semibold text-blue-700 underline">
                Thử lại
              </button>
            )}
          </p>
        )}
        {ready && students && (
          <p role="status" className={found.length > 0 ? "sr-only" : "text-gray-600"}>
            {found.length > 0 ? `Tìm thấy ${found.length} học sinh.` : "Không tìm thấy học sinh."}
          </p>
        )}
        {found.length > 0 && (
          <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200">
            {found.slice(0, MAX_SHOWN).map((student) => {
              const linked = linkedIds.includes(student._id);
              const reason = linked ? null : blockedReason(student);
              return (
                <li key={student._id} className="flex flex-wrap items-center gap-2.5 px-3.5 py-3">
                  <ChildAvatar name={student.name} avatarUrl={student.avatarUrl} />
                  <div className="min-w-0 flex-1 basis-36">
                    <p className="text-gray-900">
                      <strong>{student.name}</strong>
                      {student.studentCode && ` · ${student.studentCode}`}
                    </p>
                    <p className="text-gray-600">
                      {classNamesOf(classes, student._id)}
                      {reason && ` · ${reason}`}
                    </p>
                  </div>
                  {linked || reason ? (
                    <span className="ml-auto shrink-0 text-gray-600">
                      {linked ? "Đã liên kết" : "Không gán được"}
                    </span>
                  ) : (
                    <Button
                      variant="outline"
                      className="ml-auto min-h-10 shrink-0"
                      aria-label={`Thêm ${student.name}`}
                      disabled={busy}
                      onClick={async () => {
                        if (await onAdd(student)) setQ("");
                      }}
                    >
                      Thêm
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {found.length > MAX_SHOWN && (
          <p className="mt-2 text-gray-600">
            Đang hiện {MAX_SHOWN} trong {found.length} học sinh, gõ thêm để thu hẹp.
          </p>
        )}
      </div>
    </div>
  );
}

"use client";

/**
 * LRN-01.WEB: tab "Bài tập" của học sinh. 3 nhóm Cần làm / Đã nộp / Đã chấm.
 * Desktop: danh sách bên trái, chi tiết bên phải. Khổ hẹp: bấm bài để mở chi tiết,
 * có nút "← Danh sách" để quay lại.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Card } from "@/components/ui/card";
import { logWarn } from "@/lib/log";
import {
  type AssignmentGroup,
  type StudentAssignmentItem,
  groupOf,
  sortForGroup,
  studentAssignmentService,
  submissionErrorMessage,
} from "@/lib/services/student-assignment.service";
import AssignmentDetail from "./assignment-detail";
import { StateBadge, formatDateTime } from "./assignment-badges";

const GROUPS: { key: AssignmentGroup; label: string; empty: string }[] = [
  { key: "todo", label: "Cần làm", empty: "Không còn bài nào cần làm." },
  { key: "submitted", label: "Đã nộp", empty: "Chưa có bài nào chờ chấm." },
  { key: "graded", label: "Đã chấm", empty: "Chưa có bài nào được chấm." },
];

export default function StudentAssignmentsTab() {
  const [items, setItems] = useState<StudentAssignmentItem[] | null>(null);
  const [studentId, setStudentId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [group, setGroup] = useState<AssignmentGroup>("todo");
  // Mở từ "Bài cần nộp" ở Tổng quan (?bai=...) thì vào thẳng bài đó.
  const wantedId = useSearchParams().get("bai");
  const [selectedId, setSelectedId] = useState<string | null>(wantedId);
  // Khổ hẹp: true khi đang xem chi tiết.
  const [showDetail, setShowDetail] = useState(!!wantedId);

  const load = useCallback(async () => {
    try {
      const view = await studentAssignmentService.getMine();
      setStudentId(view.studentId);
      setItems(view.items);
      setError(null);
    } catch (err) {
      logWarn("Không tải được bài tập", err);
      setError(submissionErrorMessage(err, "Không tải được bài tập, vui lòng thử lại."));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    studentAssignmentService
      .getMine()
      .then((view) => {
        if (!alive) return;
        setStudentId(view.studentId);
        setItems(view.items);
      })
      .catch((err: unknown) => {
        logWarn("Không tải được bài tập", err);
        if (alive) setError(submissionErrorMessage(err, "Không tải được bài tập, vui lòng thử lại."));
      });
    return () => {
      alive = false;
    };
  }, []);

  const grouped = useMemo(() => {
    const result: Record<AssignmentGroup, StudentAssignmentItem[]> = { todo: [], submitted: [], graded: [] };
    for (const item of items ?? []) result[groupOf(item)].push(item);
    for (const g of GROUPS) result[g.key] = sortForGroup(result[g.key], g.key);
    return result;
  }, [items]);

  const list = grouped[group];
  // Bài đang chọn: giữ theo id kể cả khi bài chuyển nhóm sau khi nộp.
  const selected =
    (items ?? []).find((i) => i.assignment._id === selectedId) ?? list[0] ?? null;

  // Nộp xong: giữ bài đang xem, chuyển sang nhóm "Đã nộp" để thấy bài vừa nộp.
  const handleSubmitted = async () => {
    if (selected) setSelectedId(selected.assignment._id);
    await load();
    setGroup("submitted");
  };

  if (error && !items) {
    return (
      <Card className="p-8 text-center">
        <p className="text-red-600">{error}</p>
        <button
          type="button"
          onClick={() => {
            setError(null);
            void load();
          }}
          className="mt-4 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
        >
          Thử lại
        </button>
      </Card>
    );
  }

  if (!items) {
    return <Card className="p-8 text-center text-gray-500">Đang tải bài tập…</Card>;
  }

  return (
    <Card className="overflow-hidden p-0">
      <div className="grid lg:grid-cols-[360px_1fr]">
        <div className={`border-gray-100 p-3 lg:block lg:border-r ${showDetail ? "hidden" : "block"}`}>
          <div className="mb-3 flex rounded-xl bg-gray-100 p-1" role="tablist" aria-label="Nhóm bài tập">
            {GROUPS.map((g) => (
              <button
                key={g.key}
                type="button"
                role="tab"
                aria-selected={group === g.key}
                onClick={() => {
                  setGroup(g.key);
                  setSelectedId(null);
                }}
                className={`flex-1 rounded-lg py-1.5 text-sm transition-colors ${
                  group === g.key ? "bg-white font-semibold text-gray-900 shadow-sm" : "text-gray-600"
                }`}
              >
                {g.label} ({grouped[g.key].length})
              </button>
            ))}
          </div>

          {list.length === 0 ? (
            <p className="px-2 py-8 text-center text-sm text-gray-500">
              {GROUPS.find((g) => g.key === group)?.empty}
            </p>
          ) : (
            <ul className="space-y-2">
              {list.map((item) => {
                const active = selected?.assignment._id === item.assignment._id;
                return (
                  <li key={item.assignment._id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(item.assignment._id);
                        setShowDetail(true);
                      }}
                      className={`w-full rounded-xl border p-3 text-left transition-colors ${
                        active ? "border-blue-500 bg-blue-50" : "border-gray-100 hover:border-blue-200"
                      }`}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-gray-900">{item.assignment.title}</span>
                        <StateBadge item={item} />
                      </span>
                      <span className="mt-1 block text-xs text-gray-600">
                        {item.assignment.className} ·{" "}
                        {group === "todo"
                          ? `Hạn ${formatDateTime(item.assignment.dueDate)}`
                          : item.submission
                            ? `Nộp ${formatDateTime(item.submission.submittedAt)}`
                            : `Hạn ${formatDateTime(item.assignment.dueDate)}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className={`p-4 md:p-6 lg:block ${showDetail ? "block" : "hidden"}`}>
          {selected ? (
            <AssignmentDetail
              key={selected.assignment._id}
              studentId={studentId}
              item={selected}
              onBack={() => setShowDetail(false)}
              onSubmitted={handleSubmitted}
            />
          ) : (
            <p className="py-12 text-center text-sm text-gray-500">Chọn một bài tập để xem chi tiết.</p>
          )}
        </div>
      </div>
    </Card>
  );
}

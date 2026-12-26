/** Nhãn trạng thái và định dạng ngày cho tab Bài tập của học sinh. */
import type { StudentAssignmentItem } from "@/lib/services/student-assignment.service";

export function formatDateTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

function badgeOf(item: StudentAssignmentItem): { label: string; className: string } | null {
  if (item.grade) {
    return {
      label: `${item.grade.score.toLocaleString("vi-VN")}/${item.grade.maxScore.toLocaleString("vi-VN")} điểm`,
      className: "bg-emerald-50 text-emerald-700",
    };
  }
  if (item.submission) {
    return item.submission.status === "late"
      ? { label: "Nộp muộn", className: "bg-amber-50 text-amber-800" }
      : { label: "Đã nộp", className: "bg-blue-50 text-blue-700" };
  }
  const left = new Date(item.assignment.dueDate).getTime() - Date.now();
  if (left < 0) {
    const days = Math.floor(-left / DAY_MS);
    return { label: days > 0 ? `Quá hạn ${days} ngày` : "Quá hạn", className: "bg-red-50 text-red-600" };
  }
  if (item.state === "due_today") return { label: "Hạn hôm nay", className: "bg-amber-50 text-amber-800" };
  if (left < 3 * DAY_MS) {
    return { label: `Còn ${Math.max(1, Math.ceil(left / DAY_MS))} ngày`, className: "bg-amber-50 text-amber-800" };
  }
  return null;
}

export function StateBadge({ item }: { item: StudentAssignmentItem }) {
  const badge = badgeOf(item);
  if (!badge) return null;
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}>
      {badge.label}
    </span>
  );
}

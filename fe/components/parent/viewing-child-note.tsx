import type { ChildInfo } from "@/lib/stores/parent-dashboard-store";

interface ViewingChildNoteProps {
  current: ChildInfo;
  childCount: number;
}

/** Phụ huynh có từ 2 con: nói rõ các tab đang là của con nào. Một con thì không cần. */
export default function ViewingChildNote({ current, childCount }: ViewingChildNoteProps) {
  if (childCount < 2) return null;
  return (
    <p className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
      Đang xem:{" "}
      <strong>
        {current.name}
        {current.studentCode ? ` (${current.studentCode})` : ""}
      </strong>
      . Lớp, lịch học và điểm là của con này; học phí tính cho cả {childCount} con.
    </p>
  );
}

"use client";

import Link from "next/link";
import { Pill } from "@/components/admin/scholarships/parts";
import { pathOf } from "@/lib/navigation";
import { useGet } from "@/lib/paging/use-get";
import type { Scholarship } from "@/lib/scholarships/api";
import { levelText, rangeText, statusOf } from "@/lib/scholarships/text";

/** Học bổng hiện tại trong hồ sơ học sinh. Cấp, gia hạn, dừng thì sang mục Học bổng. */
export default function StudentScholarship({
  student,
  onLeave,
}: {
  student: { _id: string; studentCode?: string };
  /** Đóng hộp đang mở trước khi sang mục Học bổng. */
  onLeave: () => void;
}) {
  const { data, error, retry } = useGet<{ current: Scholarship | null }>(
    `/scholarships/student/${student._id}`,
    {},
  );
  const current = data?.current;
  const href = current
    ? `${pathOf("admin", "scholarships")}?q=${encodeURIComponent(student.studentCode ?? current.student.name)}`
    : pathOf("admin", "scholarships");

  return (
    <section aria-label="Học bổng" className="space-y-2 rounded-xl bg-gray-50 p-4 text-sm text-gray-900">
      <h4 className="font-semibold">Học bổng</h4>
      {error ? (
        <p role="alert" className="text-red-700">
          {error}{" "}
          <button type="button" onClick={retry} className="min-h-8 font-semibold underline">
            Thử lại
          </button>
        </p>
      ) : !data ? (
        <p role="status" className="text-gray-600">
          Đang tải...
        </p>
      ) : current ? (
        <>
          <p className="wrap-break-word">
            <b>{current.type?.name ?? "Chưa ghi loại"}</b>, giảm {levelText(current)}
          </p>
          <p>Từ kỳ, đến kỳ: {rangeText(current)}</p>
          <p>
            <Pill tone={statusOf(current).tone}>{statusOf(current).label}</Pill>
          </p>
        </>
      ) : (
        <p className="text-gray-600">Học sinh không có học bổng.</p>
      )}
      <Link
        href={href}
        onClick={onLeave}
        className="inline-flex min-h-10 items-center rounded-lg font-semibold text-blue-700 underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        {current ? "Gia hạn, dừng hoặc thay ở mục Học bổng" : "Cấp học bổng ở mục Học bổng"}
      </Link>
    </section>
  );
}

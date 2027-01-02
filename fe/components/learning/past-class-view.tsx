import { useCallback, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import {
  LoadFailed,
  OverviewCard,
  OverviewLoading,
  OverviewNote,
  OverviewRow,
  StatStrip,
} from "@/components/overview/overview-ui";
import { SubjectTile } from "@/components/ui/icon";
import { formatDate } from "@/lib/date";
import { decimal } from "@/lib/decimal";
import { scoreText } from "@/lib/grades/progress";
import type { PastClass } from "@/lib/learning/api";
import { fetchPastClass, studiedText } from "@/lib/learning/family";
import { useLoad } from "@/lib/overview/use-load";

/** Chuyên cần và điểm của một lớp đã học, chỉ đến ngày rời lớp. */
export default function PastClassView({ studentId, item }: { studentId: string; item: PastClass }) {
  const list = usePathname();
  const heading = useRef<HTMLHeadingElement>(null);
  const { data, failed, retry } = useLoad(
    useCallback(() => fetchPastClass(studentId, item.enrollmentId), [studentId, item.enrollmentId]),
  );

  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  return (
    <div className="space-y-4">
      <Link
        href={list}
        replace
        className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-blue-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <ArrowLeft aria-hidden className="h-4 w-4" />
        Tiến độ học tập
      </Link>

      <section className="flex items-center gap-3 rounded-[20px] bg-white px-4 py-3.5">
        <SubjectTile subject={item.subject || item.className} />
        <div className="min-w-0 flex-1">
          <h2
            ref={heading}
            tabIndex={-1}
            className="wrap-break-word text-[17px] font-extrabold text-gray-900 focus:outline-none"
          >
            {item.className}
          </h2>
          <p className="text-sm text-gray-600">{studiedText(item)}. Chỉ xem lại đến ngày rời lớp.</p>
        </div>
      </section>

      {data && (
        <StatStrip
          stats={[
            {
              label: "Số buổi có mặt",
              value: data.attendance.total > 0 ? `${data.attendance.present}/${data.attendance.total}` : "—",
            },
            {
              label: "Điểm trung bình",
              value: data.averageGrade === null ? "—" : decimal(data.averageGrade),
            },
          ]}
        />
      )}

      <OverviewCard title="Điểm các bài">
        {failed ? (
          <LoadFailed onRetry={retry}>Chưa tải được dữ liệu của lớp này.</LoadFailed>
        ) : !data ? (
          <OverviewLoading>Đang tải dữ liệu của lớp...</OverviewLoading>
        ) : data.grades.length === 0 ? (
          <OverviewNote>Lớp này chưa có bài nào được chấm.</OverviewNote>
        ) : (
          <ul>
            {data.grades.map((grade, index) => (
              <OverviewRow key={index} title={grade.title} detail={formatDate(grade.date)}>
                <b className="shrink-0 text-lg tabular-nums text-gray-900">{scoreText(grade)}</b>
              </OverviewRow>
            ))}
          </ul>
        )}
      </OverviewCard>
    </div>
  );
}

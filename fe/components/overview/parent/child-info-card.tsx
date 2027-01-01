import LearningTag from "@/components/learning/learning-tag";
import { FooterLink, OverviewCard, OverviewNote } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { SubjectTile } from "@/components/ui/icon";
import { learningText } from "@/lib/learning/family";
import { classAverageText, type GradeSummary } from "@/lib/grades/grade-summary";
import { pathOf } from "@/lib/navigation";
import type { ChildClassInfo, ChildInfo } from "@/lib/stores/parent-dashboard-store";

/** Điểm từng lớp của con đang chọn. */
export default function ChildInfoCard({
  child,
  classes,
  summary,
  onOpenDetail,
}: {
  child: ChildInfo;
  classes: readonly ChildClassInfo[];
  summary: GradeSummary | null;
  onOpenDetail: () => void;
}) {
  const status = learningText(child);
  return (
    <OverviewCard
      title="Thông tin con"
      footer={<FooterLink href={pathOf("parent", "progress")}>Xem tiến độ học tập</FooterLink>}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3">
        <div className="text-sm text-gray-600">
          <p className="flex flex-wrap items-center gap-2">
            {child.name}
            {child.studentCode && ` (${child.studentCode})`}
            <LearningTag learningStatus={child.learningStatus} />
          </p>
          {status && <p className="mt-1">{status}</p>}
        </div>
        <Button variant="outline" onClick={onOpenDetail}>
          Xem chi tiết
        </Button>
      </div>
      {classes.length === 0 ? (
        <OverviewNote>Con chưa có lớp đang học.</OverviewNote>
      ) : (
        <ul className="grid gap-3 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-3">
          {classes.map(({ _id, name, subject, teacherName }) => (
            <li key={_id} className="flex items-center gap-3 rounded-xl border border-gray-200 p-3">
              <SubjectTile subject={subject || name} />
              <span className="min-w-0 flex-1">
                <b className="block wrap-break-word text-gray-900">{name}</b>
                <span className="block wrap-break-word text-[13px] text-gray-600">{teacherName}</span>
              </span>
              <b className="shrink-0 text-sm tabular-nums text-gray-900">
                {classAverageText(summary, _id)}
              </b>
            </li>
          ))}
        </ul>
      )}
    </OverviewCard>
  );
}

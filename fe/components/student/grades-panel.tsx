"use client";

import { useState } from "react";
import { LevelTag } from "@/components/grades/score-chip";
import GradeDetailDialog from "@/components/student/grade-detail-dialog";
import {
  ActionButton,
  OverviewCard,
  OverviewNote,
  OverviewRow,
  ProgressBar,
  StatStrip,
} from "@/components/overview/overview-ui";
import { SubjectTile } from "@/components/ui/icon";
import { subjectLook } from "@/lib/constants/subjects";
import { decimal } from "@/lib/decimal";
import { averageText, classAverageText, classSummary, type GradeSummary } from "@/lib/grades/grade-summary";
import { gradesBySubject } from "@/lib/grades/progress";
import type { StudentGradeRecord } from "@/lib/services/student-grading.service";

/** Màn Điểm số của học sinh: điểm trung bình từng lớp, bấm Chi tiết để xem từng bài. */
export default function GradesPanel({
  grades,
  summary,
}: {
  grades: StudentGradeRecord[];
  summary: GradeSummary | null;
}) {
  const [opened, setOpened] = useState<{ key: string; name: string } | null>(null);
  const subjects = gradesBySubject(grades, summary);

  return (
    <div className="space-y-4">
      <StatStrip stats={[{ label: "Điểm trung bình", value: averageText(summary) }]} />

      <OverviewCard title="Điểm từng lớp">
        {subjects.length === 0 && <OverviewNote>Chưa có bài nào được chấm.</OverviewNote>}
        <ul>
          {subjects.map((subject) => {
            const average = classSummary(summary, subject.key)?.average10 ?? null;
            return (
              <OverviewRow
                key={subject.key}
                lead={<SubjectTile subject={subject.name} />}
                title={subject.name}
                detail={`${subject.points.length} đầu điểm`}
                tag={average !== null && <LevelTag score={average} />}
                below={<ProgressBar percent={(average ?? 0) * 10} color={subjectLook(subject.name).color} />}
              >
                <p className="text-right text-2xl font-extrabold tabular-nums text-gray-900">
                  {average === null ? "—" : decimal(average)}
                  <span className="ml-1 text-[13px] font-normal text-gray-600">điểm</span>
                </p>
                <ActionButton
                  label="Chi tiết"
                  target={subject.name}
                  onClick={() => setOpened({ key: subject.key, name: subject.name })}
                />
              </OverviewRow>
            );
          })}
        </ul>
      </OverviewCard>

      {opened && (
        <GradeDetailDialog
          subject={opened.name}
          average={classAverageText(summary, opened.key)}
          grades={grades.filter((grade) => (grade.classId?._id || "unknown") === opened.key)}
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  );
}

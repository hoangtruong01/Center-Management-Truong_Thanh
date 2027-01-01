import { ChartLine } from "lucide-react";
import ScoreChart from "@/components/grades/score-chart";
import { scoreTone } from "@/components/grades/score-chip";
import { OverviewCard, StatStrip } from "@/components/overview/overview-ui";
import { IconTile, SubjectTile } from "@/components/ui/icon";
import { decimal } from "@/lib/decimal";
import { averageBefore, averageText, bestRanking, type GradeSummary } from "@/lib/grades/grade-summary";
import { changeText, gradePoints, gradesBySubject } from "@/lib/grades/progress";
import type { StudentGradeRecord } from "@/lib/services/student-grading.service";
import { cn } from "@/lib/utils";

interface ProgressPanelProps {
  title: string;
  grades: StudentGradeRecord[];
  summary: GradeSummary | null;
}

/** Màn Tiến độ của học sinh và phụ huynh. */
export default function ProgressPanel({ title, grades, summary }: ProgressPanelProps) {
  const subjects = gradesBySubject(grades, summary);
  const ranking = bestRanking(summary);
  const change = changeText(summary?.average10 ?? null, averageBefore(grades, 7));

  return (
    <div className="space-y-4">
      <StatStrip
        stats={[
          { label: "Điểm trung bình", value: <Figure note={change}>{averageText(summary)}</Figure> },
          { label: "Số bài đã chấm", value: <Figure note={`${subjects.length} môn học`}>{grades.length}</Figure> },
          {
            label: "Xếp hạng trong lớp",
            value: (
              <Figure note={ranking ? `Cao nhất trong ${ranking.classCount} lớp` : "Chưa có xếp hạng"}>
                {ranking ? `${ranking.bestRank}/${ranking.totalStudents}` : "—"}
              </Figure>
            ),
          },
        ]}
      />

      <OverviewCard title={title}>
        {grades.length === 0 ? (
          <div className="flex flex-col items-center gap-2 border-t border-gray-200 px-4 py-10 text-center text-sm text-gray-600">
            <IconTile icon={ChartLine} flat />
            <p className="font-bold text-gray-900">Chưa có dữ liệu điểm</p>
            <p>Điểm số sẽ hiển thị sau khi giáo viên chấm bài</p>
          </div>
        ) : (
          <div className="px-4 pb-4 pt-2">
            <ScoreChart points={gradePoints(grades)} />
          </div>
        )}
      </OverviewCard>

      {subjects.length > 0 && (
        <OverviewCard title="Chi tiết điểm theo môn học">
          <ul>
            {subjects.map((subject) => (
              <li key={subject.key} className="border-t border-gray-200 px-4 py-3">
                <div className="flex items-center gap-3">
                  <SubjectTile subject={subject.name} />
                  <div className="min-w-0 flex-1">
                    <p className="wrap-break-word font-bold text-gray-900">{subject.name}</p>
                    <p className="text-[13px] text-gray-600">
                      {subject.points.length} bài kiểm tra
                      {subject.rank !== null && ` · Hạng ${subject.rank}/${subject.classSize}`}
                    </p>
                  </div>
                </div>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {subject.points.map((point) => (
                    <li key={point.id} className="flex items-center gap-2.5 text-[13px]">
                      <span
                        className={cn(
                          "w-11 shrink-0 rounded-lg py-1.5 text-center text-sm font-bold tabular-nums",
                          scoreTone(point.score),
                        )}
                      >
                        {decimal(point.score)}
                      </span>
                      <span className="min-w-0">
                        <span className="block wrap-break-word text-gray-900">{point.title}</span>
                        <span className="text-gray-600">{point.date}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </OverviewCard>
      )}
    </div>
  );
}

function Figure({ note, children }: { note: string | null; children: React.ReactNode }) {
  return (
    <>
      {children}
      {note && <span className="block text-[13px] font-normal leading-snug text-gray-600">{note}</span>}
    </>
  );
}

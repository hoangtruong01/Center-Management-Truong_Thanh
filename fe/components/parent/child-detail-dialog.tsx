import type { ReactNode } from "react";
import ScoreChart from "@/components/grades/score-chart";
import { OverviewNote, OverviewRow, StatStrip } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SubjectTile } from "@/components/ui/icon";
import { averageText, classAverageText, type GradeSummary } from "@/lib/grades/grade-summary";
import { gradeLevel, gradePoints, gradesBySubject } from "@/lib/grades/progress";
import type { StudentGradeRecord } from "@/lib/services/student-grading.service";

interface ChildDetailDialogProps {
  name: string;
  studentCode?: string;
  grades: StudentGradeRecord[];
  summary: GradeSummary | null;
  onClose: () => void;
}

/** Chi tiết học tập của con, mở từ Tổng quan phụ huynh. */
export default function ChildDetailDialog({ name, studentCode, grades, summary, onClose }: ChildDetailDialogProps) {
  const subjects = gradesBySubject(grades, summary);
  const average = summary?.average10 ?? null;
  const teacherOf = (key: string) =>
    grades.find((grade) => (grade.classId?._id || "unknown") === key)?.gradedBy?.name || "Giáo viên";
  const feedback = grades
    .filter((grade) => grade.feedback)
    .sort((a, b) => new Date(b.gradedAt).getTime() - new Date(a.gradedAt).getTime())
    .slice(0, 5);

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-4xl bg-gray-50">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>{studentCode || "Học viên"}</DialogDescription>
        </DialogHeader>
        <div className="my-4 space-y-4">
          <StatStrip
            stats={[
              { label: "Điểm trung bình (hệ 10)", value: averageText(summary) },
              { label: "Khóa học", value: subjects.length },
              { label: "Bài kiểm tra", value: grades.length },
              { label: "Xếp loại", value: average === null ? "—" : gradeLevel(average).label },
            ]}
          />
          <Block title="Tiến độ điểm số">
            {grades.length > 0 ? (
              <div className="px-4 pb-4 pt-2">
                <ScoreChart points={gradePoints(grades)} />
              </div>
            ) : (
              <OverviewNote>Chưa có dữ liệu biểu đồ</OverviewNote>
            )}
          </Block>
          <Block title="Các khóa học">
            {subjects.length === 0 && <OverviewNote>Chưa có dữ liệu khóa học</OverviewNote>}
            <ul>
              {subjects.map((subject) => (
                <OverviewRow
                  key={subject.key}
                  lead={<SubjectTile subject={subject.name} />}
                  title={subject.name}
                  detail={`${subject.points.length} bài kiểm tra · ${teacherOf(subject.key)}`}
                >
                  <b className="tabular-nums text-gray-900">{classAverageText(summary, subject.key)}</b>
                </OverviewRow>
              ))}
            </ul>
          </Block>
          <Block title="Nhận xét từ giáo viên (mới nhất)">
            {feedback.length === 0 && <OverviewNote>Chưa có nhận xét nào.</OverviewNote>}
            <ul>
              {feedback.map((grade) => (
                <li key={grade._id} className="border-t border-gray-200 px-4 py-3">
                  <p className="wrap-break-word text-sm text-gray-900">{grade.feedback}</p>
                  <p className="mt-1 text-[13px] text-gray-600">
                    {grade.gradedBy?.name || "Giáo viên"} · {grade.classId?.name || "Môn học"} ·{" "}
                    {new Date(grade.gradedAt).toLocaleDateString("vi-VN")}
                  </p>
                </li>
              ))}
            </ul>
          </Block>
        </div>
        <Button className="w-full" onClick={onClose}>
          Đóng
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[20px] bg-white">
      <h3 className="px-4 pb-1.5 pt-3.5 text-[17px] font-extrabold text-gray-900">{title}</h3>
      {children}
    </section>
  );
}

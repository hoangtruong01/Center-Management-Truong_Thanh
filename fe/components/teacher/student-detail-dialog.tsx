"use client";

import { useEffect, useState } from "react";
import ScoreChart from "@/components/grades/score-chart";
import { LoadFailed, OverviewNote, StatStrip } from "@/components/overview/overview-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { averageText } from "@/lib/grades/grade-summary";
import { gradePoints } from "@/lib/grades/progress";
import { logError } from "@/lib/log";
import { studentGradingService, type StudentGradeRecord } from "@/lib/services/student-grading.service";
import { GRADE_CATEGORY_LABELS } from "@/lib/services/teacher-grading.service";

interface StudentDetailDialogProps {
  student: { _id: string; name: string; email: string };
  onClose: () => void;
}

const NO_GRADES: StudentGradeRecord[] = [];

/** Hai phần tải riêng, null là phần đó lỗi: lỗi điểm trung bình thì vẫn xem được danh sách điểm. */
interface Loaded {
  grades: StudentGradeRecord[] | null;
  average: string | null;
}

/** Điểm của một học sinh, chỉ gồm các lớp giáo viên này dạy (server lọc). */
export default function StudentDetailDialog({ student, onClose }: StudentDetailDialogProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const orNull = (err: unknown) => {
      logError("Failed to fetch student grades:", err);
      return null;
    };
    Promise.all([
      studentGradingService.getMyGrades(student._id).catch(orNull),
      studentGradingService.getSummary(student._id).then(averageText).catch(orNull),
    ]).then(([grades, average]) => !cancelled && setLoaded({ grades, average }));
    return () => {
      cancelled = true;
    };
  }, [student._id, attempt]);

  const retry = () => {
    setLoaded(null);
    setAttempt((n) => n + 1);
  };

  const grades = loaded?.grades;
  const list = grades ?? NO_GRADES;
  /** Chưa có số thì nói là đang tải hoặc chưa tải được, không hiện 0. */
  const unknown = loaded ? "—" : "…";
  const newest = [...list].sort((a, b) => new Date(b.gradedAt).getTime() - new Date(a.gradedAt).getTime());
  const scoreOf = (category: string) =>
    list.find((grade) => grade.gradingSheetId?.category === category)?.score.toLocaleString("vi-VN") ?? (grades ? "—" : unknown);

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-3xl">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>{student.name}</DialogTitle>
          <DialogDescription className="wrap-break-word">
            Mã HS {student._id.substring(0, 8)}... · {student.email}
          </DialogDescription>
        </DialogHeader>

        <div className="my-4 space-y-4">
          <div className="overflow-hidden rounded-[20px] border border-gray-200">
            <StatStrip
              stats={[
                { label: "Điểm trung bình (hệ 10)", value: loaded?.average ?? unknown },
                { label: "Điểm giữa kỳ", value: scoreOf("giua_ky") },
                { label: "Điểm cuối kỳ", value: scoreOf("cuoi_ky") },
                { label: "Số bài kiểm tra", value: grades?.length ?? unknown },
              ]}
            />
          </div>

          {loaded && (!loaded.grades || loaded.average === null) && (
            <LoadFailed onRetry={retry}>
              {loaded.grades ? "Chưa tải được điểm trung bình." : "Chưa tải được điểm của học sinh."}
            </LoadFailed>
          )}

          <section hidden={loaded !== null && !grades}>
            <h3 className="mb-2 font-extrabold text-gray-900">Biểu đồ điểm số (thang 10)</h3>
            {!loaded ? (
              <SkeletonRegion label="Đang tải điểm...">
                <Skeleton className="h-64 w-full" />
              </SkeletonRegion>
            ) : list.length > 0 ? (
              <ScoreChart points={gradePoints(list)} />
            ) : (
              <OverviewNote>Chưa có dữ liệu điểm</OverviewNote>
            )}
          </section>

          {newest.length > 0 && (
            <section>
              <h3 className="font-extrabold text-gray-900">Danh sách điểm gần đây</h3>
              <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
                {newest.map((grade) => (
                  <li key={grade._id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="wrap-break-word font-bold text-gray-900">
                        {grade.gradingSheetId?.title || "Bài kiểm tra"}
                      </p>
                      <p className="text-[13px] text-gray-600">
                        {[categoryLabel(grade), new Date(grade.gradedAt).toLocaleDateString("vi-VN")]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {grade.feedback && (
                        <p className="mt-0.5 wrap-break-word text-[13px] text-gray-700">{grade.feedback}</p>
                      )}
                    </div>
                    <b className="shrink-0 tabular-nums text-gray-900">
                      {grade.score.toLocaleString("vi-VN")}/{grade.maxScore.toLocaleString("vi-VN")}
                    </b>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <Button className="w-full" onClick={onClose}>
          Đóng
        </Button>
      </DialogContent>
    </Dialog>
  );
}

const categoryLabel = (grade: StudentGradeRecord) =>
  GRADE_CATEGORY_LABELS[grade.gradingSheetId?.category as keyof typeof GRADE_CATEGORY_LABELS];

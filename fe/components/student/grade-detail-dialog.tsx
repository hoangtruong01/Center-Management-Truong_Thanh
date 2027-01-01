import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { StudentGradeRecord } from "@/lib/services/student-grading.service";
import { GRADE_CATEGORY_LABELS } from "@/lib/services/teacher-grading.service";

interface GradeDetailDialogProps {
  subject: string;
  average: string;
  grades: StudentGradeRecord[];
  onClose: () => void;
}

export default function GradeDetailDialog({ subject, average, grades, onClose }: GradeDetailDialogProps) {
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Chi tiết điểm số - {subject}</DialogTitle>
          <DialogDescription>
            Điểm trung bình thang 10: <b className="text-gray-900">{average}</b>
          </DialogDescription>
        </DialogHeader>
        {grades.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-600">Chưa có dữ liệu điểm chi tiết.</p>
        ) : (
          <ul className="my-4 divide-y divide-gray-200 border-y border-gray-200">
            {grades.map((grade) => (
              <li key={grade._id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="wrap-break-word font-bold text-gray-900">
                    {grade.gradingSheetId?.title || "Bài kiểm tra"}
                  </p>
                  <p className="text-[13px] text-gray-600">
                    Ngày {new Date(grade.gradedAt).toLocaleDateString("vi-VN")} · {categoryLabel(grade)}
                  </p>
                  {grade.feedback && (
                    <p className="mt-1 wrap-break-word text-[13px] text-gray-700">Nhận xét: {grade.feedback}</p>
                  )}
                </div>
                <p className="shrink-0 text-lg font-extrabold tabular-nums text-gray-900">
                  {grade.score.toLocaleString("vi-VN")}/{grade.maxScore.toLocaleString("vi-VN")}
                </p>
              </li>
            ))}
          </ul>
        )}
        <Button className="w-full" onClick={onClose}>
          Đóng
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function categoryLabel(grade: StudentGradeRecord) {
  const category = grade.gradingSheetId?.category;
  return GRADE_CATEGORY_LABELS[category as keyof typeof GRADE_CATEGORY_LABELS] || category || "Khác";
}

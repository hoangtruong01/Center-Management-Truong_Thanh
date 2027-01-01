"use client";

/** Chi tiết một bài tập: đề bài, file đề, hạn nộp; form nộp hoặc bài đã nộp + điểm. */
import { ClipboardCheck } from "lucide-react";
import { InlineIcon } from "@/components/ui/icon";
import { submissionFileLabel } from "@/lib/services/submission-files";
import type { SentWork, StudentAssignmentItem } from "@/lib/services/student-assignment.service";
import FileItem from "./file-item";
import SubmissionForm from "./submission-form";
import { StateBadge, formatDateTime } from "./assignment-badges";

interface Props {
  studentId: string;
  item: StudentAssignmentItem;
  onBack?: () => void;
  onSubmitted: (sent?: SentWork) => void;
}

export default function AssignmentDetail({ studentId, item, onBack, onSubmitted }: Props) {
  const { assignment, submission, grade } = item;
  const meta = [
    assignment.className,
    assignment.subjectName,
    assignment.teacherName && `GV ${assignment.teacherName}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-4">
      {onBack && (
        <button type="button" onClick={onBack} className="text-sm font-medium text-blue-600 lg:hidden">
          ← Danh sách
        </button>
      )}

      <div>
        <h3 className="text-lg font-bold text-gray-900">
          {assignment.type === "test" && <InlineIcon icon={ClipboardCheck} />}
          {assignment.title}
        </h3>
        <p className="mt-1 text-sm text-gray-500">{meta}</p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-600">
          Hạn nộp: {formatDateTime(assignment.dueDate)}
          <StateBadge item={item} />
        </p>
      </div>

      <section className="rounded-xl border border-gray-100 p-4">
        <p className="font-semibold text-gray-800">Đề bài</p>
        <p className="mt-2 whitespace-pre-line text-sm text-gray-700">
          {assignment.description || "Giáo viên không ghi thêm mô tả."}
        </p>
        {assignment.attachments.length > 0 && (
          <div className="mt-3 space-y-2">
            {assignment.attachments.map((url, i) => (
              <FileItem key={url} url={url} fileName={submissionFileLabel(url, i)} />
            ))}
          </div>
        )}
      </section>

      {grade && (
        <section className="flex items-start gap-4 rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
          <div className="text-center">
            <p className="text-3xl font-bold text-emerald-700">{grade.score.toLocaleString("vi-VN")}</p>
            <p className="text-xs text-gray-500">/ {grade.maxScore.toLocaleString("vi-VN")}</p>
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-gray-800">Nhận xét của giáo viên</p>
            <p className="mt-1 whitespace-pre-line text-sm text-gray-700">
              {grade.feedback || "Giáo viên chưa ghi nhận xét."}
            </p>
            <p className="mt-1 text-xs text-gray-500">Chấm lúc {formatDateTime(grade.gradedAt)}</p>
          </div>
        </section>
      )}

      {submission ? (
        <section className="rounded-xl border border-gray-100 p-4">
          <p className="font-semibold text-gray-800">Bài đã nộp</p>
          <p className="mt-1 text-sm text-gray-500">
            {submission.status === "late" ? "Nộp muộn" : "Nộp đúng hạn"} lúc {formatDateTime(submission.submittedAt)}
          </p>
          {submission.content && (
            <p className="mt-2 whitespace-pre-line rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
              {submission.content}
            </p>
          )}
          {submission.files.length > 0 && (
            <div className="mt-3 space-y-2">
              {submission.files.map((f) => (
                <FileItem key={f.fileUrl} url={f.fileUrl} fileName={f.fileName} size={f.size} mimeType={f.mimeType} />
              ))}
            </div>
          )}
          <p className="mt-3 text-xs text-gray-500">Bài đã nộp thì không nộp lại được.</p>
        </section>
      ) : (
        <section className="rounded-xl border border-gray-100 p-4">
          <p className="mb-3 font-semibold text-gray-800">Nộp bài</p>
          <SubmissionForm studentId={studentId} assignmentId={assignment._id} dueDate={assignment.dueDate} onSubmitted={onSubmitted} />
        </section>
      )}
    </div>
  );
}

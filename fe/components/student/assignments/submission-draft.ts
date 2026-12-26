/**
 * Bản nháp bài nộp trong sessionStorage: nội dung và các file đã tải lên BE nhưng chưa nộp.
 * Vì sao cần: file đã tải nằm trên BE và tính vào giới hạn 10 file chờ nộp mỗi bài. Nếu HS
 * đổi tab hoặc tải lại trang mà form quên danh sách này thì HS mất bài đang làm, và tải lại
 * vài lần là hết lượt. Khoá theo học sinh + bài tập để người khác dùng chung máy không thấy.
 */
import type { SubmissionFileInfo } from "@/lib/services/submission-files";

export interface SubmissionDraft {
  content: string;
  files: SubmissionFileInfo[];
}

const EMPTY: SubmissionDraft = { content: "", files: [] };

export const draftKey = (studentId: string, assignmentId: string) =>
  `submission-draft:${studentId}:${assignmentId}`;

export function readDraft(key: string): SubmissionDraft {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<SubmissionDraft>;
    return {
      content: typeof parsed.content === "string" ? parsed.content : "",
      files: Array.isArray(parsed.files) ? parsed.files.filter((f) => !!f?.fileUrl) : [],
    };
  } catch {
    return EMPTY;
  }
}

export function writeDraft(key: string, draft: SubmissionDraft): void {
  try {
    if (!draft.content && draft.files.length === 0) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    /* trình duyệt chặn lưu trữ: form vẫn dùng được, chỉ không giữ nháp */
  }
}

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

const PREFIX = "submission-draft:";

/** Xoá mọi bản nháp. Gọi khi người dùng đăng xuất để không để lại bài trên máy dùng chung. */
export function clearDrafts(): void {
  try {
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith(PREFIX))
      .forEach((key) => sessionStorage.removeItem(key));
  } catch {
    /* trình duyệt chặn lưu trữ: không có nháp để xoá */
  }
}

export const draftKey = (studentId: string, assignmentId: string) =>
  `${PREFIX}${studentId}:${assignmentId}`;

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

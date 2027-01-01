/**
 * LRN-01.WEB: học sinh xem và nộp bài tập.
 * Luồng giống mobile (mobile/lib/assignments/*):
 *   1. GET /assignments/my: bài tập của HS kèm trạng thái, bài nộp, điểm.
 *   2. POST /submissions/upload: tải từng file, nhận đường dẫn riêng "/submissions/files/<id>".
 *   3. POST /submissions: nộp bài với nội dung + danh sách đường dẫn file.
 *   DELETE /submissions/files/<id>: bỏ file đã tải nhưng chưa nộp.
 * Giới hạn lấy theo BE (submission-file-types.ts, submission.schema.ts).
 */
import type { AxiosError } from "axios";
import api, { apiErrorCode } from "@/lib/api";
import type { SubmissionFileInfo } from "@/lib/services/submission-files";

export const SUBMISSION_MAX_FILES = 5;
export const SUBMISSION_FILE_MAX_MB = 10;
export const SUBMISSION_FILE_MAX_BYTES = SUBMISSION_FILE_MAX_MB * 1024 * 1024;
export const SUBMISSION_CONTENT_MAX = 5000;

/** Cùng danh sách đuôi file với BE. */
export const SUBMISSION_FILE_EXTENSIONS = [
  "pdf", "jpg", "jpeg", "png", "webp", "heic", "heif",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt",
] as const;

/** Cho thuộc tính accept của ô chọn file. */
export const SUBMISSION_FILE_ACCEPT = SUBMISSION_FILE_EXTENSIONS.map((e) => `.${e}`).join(",");

export type StudentAssignmentState =
  | "open"
  | "due_today"
  | "overdue"
  | "submitted"
  | "late"
  | "graded";

export interface StudentAssignmentItem {
  assignment: {
    _id: string;
    title: string;
    description?: string;
    type: "assignment" | "test";
    dueDate: string;
    maxScore: number;
    attachments: string[];
    classId: string;
    className: string;
    subjectName?: string;
    teacherName?: string;
  };
  state: StudentAssignmentState;
  submission: {
    _id: string;
    submittedAt: string;
    status: "submitted" | "late";
    content?: string;
    fileUrls: string[];
    files: SubmissionFileInfo[];
  } | null;
  grade: {
    score: number;
    maxScore: number;
    feedback?: string;
    gradedAt: string;
  } | null;
}

export interface StudentAssignmentsView {
  studentId: string;
  classes: { _id: string; name: string }[];
  counts: Record<StudentAssignmentState, number> & { total: number };
  items: StudentAssignmentItem[];
}

/** Bài vừa nộp, server trả về cùng dạng với `submission` ở danh sách. */
export type SentWork = NonNullable<StudentAssignmentItem["submission"]>;

/** Nhóm hiển thị trên web: Cần làm / Đã nộp / Đã chấm. */
export type AssignmentGroup = "todo" | "submitted" | "graded";

export function groupOf(item: StudentAssignmentItem): AssignmentGroup {
  if (item.grade || item.state === "graded") return "graded";
  if (item.submission) return "submitted";
  return "todo";
}

/**
 * Sắp xếp trong nhóm: "Cần làm" thì quá hạn và gần hạn lên đầu;
 * hai nhóm còn lại thì mới nộp/mới chấm lên đầu.
 */
export function sortForGroup(
  items: StudentAssignmentItem[],
  group: AssignmentGroup,
): StudentAssignmentItem[] {
  const time = (s?: string | null) => (s ? new Date(s).getTime() : 0);
  const copy = [...items];
  if (group === "todo") {
    return copy.sort((a, b) => time(a.assignment.dueDate) - time(b.assignment.dueDate));
  }
  if (group === "graded") {
    return copy.sort((a, b) => time(b.grade?.gradedAt) - time(a.grade?.gradedAt));
  }
  return copy.sort((a, b) => time(b.submission?.submittedAt) - time(a.submission?.submittedAt));
}

/** Bài chưa nộp: quá hạn lên đầu, trong mỗi nhóm thì hạn gần hiện tại nhất trước. */
export function nearestDueFirst(
  items: readonly StudentAssignmentItem[],
  now: Date,
): StudentAssignmentItem[] {
  const left = (item: StudentAssignmentItem) =>
    new Date(item.assignment.dueDate).getTime() - now.getTime();
  return items
    .filter((item) => groupOf(item) === "todo")
    .sort(
      (a, b) =>
        Number(left(a) >= 0) - Number(left(b) >= 0) || Math.abs(left(a)) - Math.abs(left(b)),
    );
}

/** Câu tiếng Việt cho lỗi nộp bài. Ưu tiên câu của BE (đã là tiếng Việt). */
const SUBMISSION_ERROR_TEXT: Record<string, string> = {
  ALREADY_SUBMITTED: "Em đã nộp bài này rồi.",
  SUBMISSION_EMPTY: "Cần có nội dung hoặc ít nhất một file.",
  TOO_MANY_FILES: `Tối đa ${SUBMISSION_MAX_FILES} file cho một bài nộp.`,
  INVALID_ATTACHMENT: "Có file không hợp lệ, hãy bỏ file đó rồi tải lại.",
};

export function submissionErrorMessage(error: unknown, fallback: string): string {
  const err = error as AxiosError<{ message?: string | string[] }>;
  if (!err?.response) {
    if (err?.code === "ERR_CANCELED") return "Đã huỷ tải lên.";
    return "Mất kết nối mạng. Kiểm tra mạng rồi thử lại.";
  }
  const raw = err.response.data?.message;
  const message = Array.isArray(raw) ? raw[0] : raw;
  if (message && /[À-ỹ]/.test(message)) return message;
  const code = apiErrorCode(error);
  return (code && SUBMISSION_ERROR_TEXT[code]) || fallback;
}

/** Kiểm file trước khi tải lên. Trả câu lỗi, hoặc null nếu hợp lệ. */
export function checkSubmissionFile(file: File): string | null {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  if (!(SUBMISSION_FILE_EXTENSIONS as readonly string[]).includes(ext)) {
    return "Định dạng không hỗ trợ";
  }
  if (file.size > SUBMISSION_FILE_MAX_BYTES) {
    return `File quá lớn (tối đa ${SUBMISSION_FILE_MAX_MB} MB)`;
  }
  if (file.size === 0) return "File rỗng";
  return null;
}

class StudentAssignmentService {
  async getMine(): Promise<StudentAssignmentsView> {
    const res = await api.get<StudentAssignmentsView>("/assignments/my");
    return res.data;
  }

  async uploadFile(
    assignmentId: string,
    file: File,
    onProgress?: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<SubmissionFileInfo> {
    const form = new FormData();
    form.append("assignmentId", assignmentId);
    form.append("file", file);
    const res = await api.post<SubmissionFileInfo>("/submissions/upload", form, {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 120_000,
      signal,
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
      },
    });
    return res.data;
  }

  /**
   * Bỏ file đã tải nhưng chưa nộp. Lỗi thì bỏ qua (không chặn HS); file sót lại vẫn
   * tính vào giới hạn 10 file chờ nộp của BE cho bài này.
   */
  async removeUploadedFile(fileUrl: string): Promise<void> {
    await api.delete(fileUrl).catch(() => undefined);
  }

  async submit(data: {
    assignmentId: string;
    content?: string;
    fileUrls: string[];
  }): Promise<SentWork> {
    const res = await api.post<SentWork>("/submissions", data);
    return res.data;
  }
}

export const studentAssignmentService = new StudentAssignmentService();

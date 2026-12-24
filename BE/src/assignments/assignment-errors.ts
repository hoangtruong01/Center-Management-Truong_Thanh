/**
 * Mã lỗi cố định của module bài tập: app và web dựa vào mã, không dựa vào câu chữ.
 * Body lỗi: { statusCode, code, message }.
 */
export const ASSIGNMENT_ERROR = {
  // GET /assignments/my
  NO_LINKED_CHILD: 'NO_LINKED_CHILD',
  CHILD_REQUIRED: 'CHILD_REQUIRED',
  STUDENT_REQUIRED: 'STUDENT_REQUIRED',
  // POST/PATCH/DELETE /assignments
  /** 400: hạn nộp ở quá khứ (tạo mới, hoặc sửa có đổi hạn nộp). */
  DUE_IN_PAST: 'ASSIGNMENT_DUE_IN_PAST',
  /** 409: đã có bài nộp nên không đổi lớp / không xoá được. */
  HAS_SUBMISSIONS: 'ASSIGNMENT_HAS_SUBMISSIONS',
  /** 409: đã có điểm nên không đổi điểm tối đa được. */
  HAS_GRADES: 'ASSIGNMENT_HAS_GRADES',
} as const;

export const ASSIGNMENT_ERROR_MESSAGE = {
  DUE_IN_PAST: 'Hạn nộp phải sau thời điểm hiện tại',
  HAS_SUBMISSIONS_DELETE: 'Bài đã có học sinh nộp, không xoá được',
  HAS_SUBMISSIONS_MOVE: 'Bài đã có học sinh nộp, không chuyển sang lớp khác được',
  HAS_GRADES: 'Bài đã có điểm, không đổi được điểm tối đa',
} as const;

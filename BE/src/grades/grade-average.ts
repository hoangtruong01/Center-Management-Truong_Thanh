/**
 * Quy ước điểm trung bình (LRN-02). Web và app hiện đúng số này, không tự tính lại.
 * - Công thức: tổng điểm / tổng điểm tối đa của các bài đã chấm.
 * - Chỉ làm tròn một lần, tới 1% (tức 0,1 điểm), đúng nửa thì làm tròn lên: 83,5% => 84% và 8,4.
 *   averagePercent luôn bằng average10 x 10 nên hai số không lệch nhau.
 * - Chưa có bài nào được chấm: null, không phải 0.
 */
export interface GradeAverage {
  /** Thang 10, 1 chữ số thập phân. */
  average10: number | null;
  /** Số nguyên 0-100. */
  averagePercent: number | null;
}

export function gradeAverage(score: number, maxScore: number): GradeAverage {
  if (!(maxScore > 0)) return { average10: null, averagePercent: null };
  // toFixed(6) bỏ sai số của số thực, để 28,499999999999996 được hiểu là 28,5.
  const averagePercent = Math.round(
    Number(((score * 100) / maxScore).toFixed(6)),
  );
  return { average10: averagePercent / 10, averagePercent };
}

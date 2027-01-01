import { errorText } from "@/lib/approvals/requests";
import { grantScholarship, type ScholarshipMode } from "@/lib/scholarships/api";
import { thisPeriod, valueError } from "@/lib/scholarships/text";

/** Học bổng chọn ngay trong hộp thêm học sinh. */
export interface NewScholarship {
  typeId: string;
  mode: ScholarshipMode;
  value: string;
}

export const newScholarshipError = ({ typeId, mode, value }: NewScholarship) =>
  typeId ? valueError(mode, Number(value)) : "Hãy chọn loại học bổng.";

/**
 * Cấp cho tài khoản vừa tạo, từ kỳ này và không thời hạn, như trước nay.
 * Trả câu báo lỗi, rỗng là xong: tài khoản đã có rồi nên không được báo là tạo hỏng.
 */
export async function grantToNewStudent(
  studentId: string,
  { typeId, mode, value }: NewScholarship,
): Promise<string> {
  try {
    await grantScholarship({
      studentId,
      typeId,
      mode,
      value: Number(value),
      fromPeriod: thisPeriod(),
      toPeriod: null,
      reason: "Nhập khi tạo tài khoản",
      applyToUnpaid: false,
    });
    return "";
  } catch (error) {
    return `Đã tạo tài khoản nhưng chưa cấp được học bổng: ${errorText(error, "máy chủ chưa phản hồi")} Hãy cấp lại ở mục Học bổng.`;
  }
}

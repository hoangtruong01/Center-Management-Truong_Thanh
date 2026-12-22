import { Types } from 'mongoose';

/**
 * User.branchId lưu dạng CHUỖI (quyết định BE-15: giữ nguyên), còn branchId ở lớp, chi phí,
 * tài liệu, thanh toán... lưu ObjectId. find() của Mongoose tự đổi kiểu theo schema, nhưng
 * aggregate() thì KHÔNG: trong $match / $expr phải so khớp cả 2 dạng.
 *
 *   { $match: { 'student.branchId': { $in: branchIdVariants(branchId) } } }
 *   { $expr: { $in: ['$branchId', branchIdVariants(branchId)] } }
 */
export function branchIdVariants(
  branchId: string | Types.ObjectId,
): Array<string | Types.ObjectId> {
  const asString = branchId.toString();
  return Types.ObjectId.isValid(asString) && /^[0-9a-fA-F]{24}$/.test(asString)
    ? [asString, new Types.ObjectId(asString)]
    : [asString];
}

/** So sánh 2 mã bất kể dạng chuỗi hay ObjectId. */
export function sameId(a: unknown, b: unknown): boolean {
  if (a === null || a === undefined || b === null || b === undefined) {
    return false;
  }
  return String(a) === String(b);
}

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

/** Điều kiện `branchId` thuộc cơ sở này cho find(), khớp cả 2 dạng lưu. Không dùng được index. */
export const inBranch = (branchId: string) => ({
  $expr: { $eq: [{ $toString: '$branchId' }, branchId.toLowerCase()] },
});

/**
 * So sánh 2 mã bất kể dạng chuỗi, ObjectId hay document đã populate.
 * Dùng bản chung của bộ kiểm quyền: bản cũ ở đây dùng String(object) nên 2 document
 * khác nhau cùng ra "[object Object]" và bị coi là bằng nhau.
 */
export { sameId } from '../common/authz/id.util';

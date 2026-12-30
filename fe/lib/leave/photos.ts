import { LEAVE_IMAGES_MAX } from "@/lib/leave/api";

const MAX_MB = 5;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

export const PHOTO_ACCEPT = TYPES.join(",");

export interface LeavePhoto {
  file: File;
  /** Ảnh thu nhỏ trong hộp. */
  preview: string;
  /** Có khi đã tải lên, để gửi lại lần hai thì không tải lại. */
  id?: string;
}

/** Kiểm trước khi gửi: server nhận JPG, PNG, WEBP tới 5 MB. */
export function addPhotos(current: LeavePhoto[], files: File[]) {
  const problems = new Set<string>();
  const good = files.filter((file) => {
    if (!TYPES.includes(file.type)) {
      problems.add("Loại ảnh này chưa gửi được. Hãy chọn ảnh JPG, PNG hoặc WEBP.");
    } else if (file.size > MAX_MB * 1024 * 1024) {
      problems.add(`Ảnh lớn hơn ${MAX_MB} MB. Hãy chọn ảnh khác.`);
    } else return true;
    return false;
  });
  const room = LEAVE_IMAGES_MAX - current.length;
  if (good.length > room) problems.add(`Mỗi đơn kèm tối đa ${LEAVE_IMAGES_MAX} ảnh.`);
  const added = good.slice(0, room).map((file) => ({ file, preview: URL.createObjectURL(file) }));
  return { photos: [...current, ...added], problem: [...problems].join(" ") };
}

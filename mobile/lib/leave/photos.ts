import api from "@/lib/api";
import { preparePickedFile, type PickedFile } from "@/lib/assignments/files";

const MAX_MB = 5;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export const MSG_PHOTO_BIG = `Ảnh lớn hơn ${MAX_MB} MB. Hãy chọn ảnh khác hoặc chụp lại.`;
export const MSG_PHOTO_TYPE = "Loại ảnh này chưa gửi được. Hãy chụp lại bằng nút Chụp ảnh, hoặc chọn ảnh JPG, PNG.";

export interface LeavePhoto extends PickedFile {
  /** Set once it is on the server, so a second try does not send it again. */
  id?: string;
}

/** Checked before anything is sent: the server takes JPG, PNG and WEBP up to 5 MB, not the iPhone's HEIC. */
export function checkPhoto(picked: Parameters<typeof preparePickedFile>[0]): LeavePhoto | { error: string } {
  if (picked.size && picked.size > MAX_MB * 1024 * 1024) return { error: MSG_PHOTO_BIG };
  const file = preparePickedFile(picked, "anh");
  return "error" in file || !TYPES.has(file.mimeType) ? { error: MSG_PHOTO_TYPE } : file;
}

export async function uploadPhoto(photo: LeavePhoto): Promise<string> {
  const form = new FormData();
  // React Native reads the file from its uri
  form.append("file", { uri: photo.uri, name: photo.name, type: photo.mimeType } as unknown as Blob);
  const { data } = await api.post("/leave-requests/images", form, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: 120000,
  });
  return String(data._id);
}

/** Best effort: the server clears unsent photos after a day. */
export const dropPhoto = (photo: LeavePhoto) =>
  photo.id ? api.delete(`/leave-requests/images/${photo.id}`).then(() => {}, () => {}) : Promise.resolve();

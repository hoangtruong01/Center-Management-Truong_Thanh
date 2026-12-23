/**
 * Mở file bài nộp của học sinh.
 * - File tải lên qua BE ("/submissions/files/<id>") là riêng tư: phải tải kèm token,
 *   nên không mở thẳng link được. Ảnh/PDF mở ở tab mới, loại khác tải về máy.
 * - Link ngoài (Cloudinary cũ, http/https) mở thẳng.
 */
import api from "@/lib/api";
import { filenameFromDisposition } from "@/lib/content-disposition";

/** files[] trong bài nộp (BE): tên thật, loại, dung lượng của từng file. */
export interface SubmissionFileInfo {
  fileUrl: string;
  fileName: string;
  mimeType: string | null;
  size: number | null;
}

const PRIVATE_FILE = /^\/submissions\/files\/[a-f0-9]{24}$/i;

export const isPrivateSubmissionFile = (url: string) => PRIVATE_FILE.test(url);

const EXT_BY_TYPE: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "text/plain": "txt",
};

const PREVIEWABLE = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

/** Tên hiển thị cho file trong danh sách. */
export function submissionFileLabel(url: string, index: number): string {
  if (isPrivateSubmissionFile(url)) return `File ${index + 1}`;
  try {
    const clean = decodeURIComponent(url.split("?")[0]);
    return clean.substring(clean.lastIndexOf("/") + 1) || `File ${index + 1}`;
  } catch {
    return `File ${index + 1}`;
  }
}

async function errorMessage(err: unknown): Promise<string> {
  const e = err as { response?: { status?: number; data?: unknown } };
  const data = e.response?.data;
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text()) as { message?: string };
      if (parsed.message) return parsed.message;
    } catch {
      /* không phải JSON */
    }
  }
  if (e.response?.status === 404) return "Không tìm thấy file, hoặc bạn không có quyền xem";
  return "Không mở được file, vui lòng thử lại";
}

/** "1,2 MB", "350 KB". */
export function formatFileSize(bytes: number | null | undefined): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/**
 * Mở file. Phải gọi trực tiếp trong sự kiện click: tab mới được mở trước khi tải
 * để trình duyệt không chặn popup.
 * Tên file khi tải về: tên gốc từ Content-Disposition; không đọc được thì `${baseName}.<đuôi>`.
 */
export async function openSubmissionFile(url: string, baseName = "bai-nop"): Promise<void> {
  if (!isPrivateSubmissionFile(url)) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }

  const tab = window.open("", "_blank");
  if (tab) tab.document.title = "Đang tải file...";
  try {
    const res = await api.get<Blob>(url, { responseType: "blob" });
    const blob = res.data;
    const type = (blob.type || "").split(";")[0].trim().toLowerCase();
    const objectUrl = URL.createObjectURL(blob);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);

    if (tab && PREVIEWABLE.has(type)) {
      tab.location.href = objectUrl;
      return;
    }
    tab?.close();
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download =
      filenameFromDisposition(res.headers?.["content-disposition"]) ??
      `${baseName}.${EXT_BY_TYPE[type] ?? "bin"}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (err) {
    tab?.close();
    throw new Error(await errorMessage(err));
  }
}

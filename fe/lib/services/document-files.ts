/**
 * Tải tài liệu học tập.
 * - File tải lên qua BE ("/uploads/documents/...") là riêng tư: tải qua GET /documents/:id/file
 *   kèm header Authorization (không gắn token lên URL), BE tự đếm lượt tải.
 * - Link ngoài (http/https) mở ở tab mới, rồi gọi PATCH /documents/:id/download để đếm lượt tải.
 */
import api, { apiErrorCode } from "@/lib/api";
import { filenameFromDisposition } from "@/lib/content-disposition";

export interface DownloadableDocument {
  _id: string;
  fileUrl: string;
  title?: string;
  originalFileName?: string;
}

/** Câu tiếng Việt cho mã lỗi tài liệu của BE. */
export const DOCUMENT_ERROR_TEXT: Record<string, string> = {
  DOCUMENT_INVALID_CLASS_IDS: "Danh sách lớp không hợp lệ, vui lòng chọn lại lớp",
  DOCUMENT_URL_REQUIRED: "Vui lòng nhập link tài liệu",
  DOCUMENT_FILE_REQUIRED: "Vui lòng chọn file",
  DOCUMENT_FILE_TYPE_UNSUPPORTED: "Loại file không được hỗ trợ",
  DOCUMENT_FILE_CONTENT_MISMATCH: "Nội dung file không khớp với loại file",
};

export const isExternalDocument = (fileUrl: string) => /^https?:\/\//i.test(fileUrl);

type HttpError = { response?: { status?: number; data?: unknown } };

/** message trong body lỗi (body có thể là Blob khi tải file). */
async function serverMessage(err: unknown): Promise<string | undefined> {
  const data = (err as HttpError).response?.data;
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text()) as { message?: unknown };
      return typeof parsed.message === "string" ? parsed.message : undefined;
    } catch {
      return undefined;
    }
  }
  const message = (data as { message?: unknown } | undefined)?.message;
  return typeof message === "string" ? message : undefined;
}

/**
 * Lỗi khi đăng, sửa, xoá tài liệu: mã lỗi → 403/404/413 → câu của server → câu dự phòng.
 * Mặc định câu 403/404 dành cho màn đăng tài liệu; thao tác khác truyền câu riêng.
 */
export async function documentErrorMessage(
  err: unknown,
  fallback = "Không lưu được tài liệu, vui lòng thử lại",
  texts: { forbidden?: string; notFound?: string } = {},
): Promise<string> {
  const code = apiErrorCode(err);
  if (code && DOCUMENT_ERROR_TEXT[code]) return DOCUMENT_ERROR_TEXT[code];
  const status = (err as HttpError).response?.status;
  if (status === 403)
    return texts.forbidden ?? "Bạn không có quyền đăng tài liệu cho chi nhánh này";
  if (status === 404)
    return texts.notFound ?? "Có lớp đã chọn không tồn tại hoặc bạn không dạy lớp đó";
  if (status === 413) return "File quá lớn, tối đa 50 MB";
  if (status && status >= 400 && status < 500) {
    const message = await serverMessage(err);
    if (message) return message;
  }
  return fallback;
}

async function downloadErrorMessage(err: unknown): Promise<string> {
  const status = (err as HttpError).response?.status;
  if (status === 403) return "Bạn không có quyền tải tài liệu này";
  if (status === 404) return "Không tìm thấy file, hoặc bạn không có quyền tải";
  return (await serverMessage(err)) ?? "Không tải được tài liệu, vui lòng thử lại";
}

function fallbackName(doc: DownloadableDocument): string {
  if (doc.originalFileName) return doc.originalFileName.replace(/[\\/]/g, "_");
  return (doc.title || "tai-lieu").replace(/[\\/:*?"<>|]/g, "_");
}

/**
 * Tải hoặc mở tài liệu. Gọi trong sự kiện click để trình duyệt không chặn tab mới.
 * Lỗi ném Error với câu tiếng Việt để hiện toast.
 */
export async function openDocumentFile(doc: DownloadableDocument): Promise<void> {
  if (isExternalDocument(doc.fileUrl)) {
    window.open(doc.fileUrl, "_blank", "noopener,noreferrer");
    await api.patch(`/documents/${doc._id}/download`).catch(() => undefined);
    return;
  }

  try {
    const res = await api.get<Blob>(`/documents/${doc._id}/file`, { responseType: "blob" });
    const objectUrl = URL.createObjectURL(res.data);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filenameFromDisposition(res.headers?.["content-disposition"]) ?? fallbackName(doc);
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (err) {
    throw new Error(await downloadErrorMessage(err));
  }
}

/**
 * Tải báo cáo Excel từ BE (module /reports) và lưu về máy.
 * BE trả file .xlsx; khi lỗi BE trả JSON nhưng axios nhận dạng Blob, nên phải đọc lại
 * để lấy câu báo lỗi.
 */
import api from "@/lib/api";

function filenameFromDisposition(header: unknown): string | null {
  if (typeof header !== "string") return null;
  const m = /filename="?([^";]+)"?/i.exec(header);
  return m ? m[1] : null;
}

async function blobErrorMessage(err: unknown, fallback: string): Promise<string> {
  const e = err as { response?: { status?: number; data?: unknown } };
  const data = e.response?.data;
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text()) as { message?: string | string[] };
      const m = parsed.message;
      if (Array.isArray(m)) return m.join(", ");
      if (m) return m;
    } catch {
      /* không phải JSON */
    }
  }
  if (e.response?.status === 404) return "Không tìm thấy lớp, hoặc bạn không phụ trách lớp này";
  if (e.response?.status === 403) return "Bạn không có quyền xuất báo cáo này";
  return fallback;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * Gọi GET path với params, lưu file. `fallbackName` dùng khi trình duyệt không đọc được
 * header Content-Disposition (CORS chưa expose).
 */
export async function downloadReport(
  path: string,
  params: Record<string, string | undefined>,
  fallbackName: string,
): Promise<void> {
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== ""),
  );
  try {
    const res = await api.get<Blob>(path, { params: clean, responseType: "blob" });
    const name = filenameFromDisposition(res.headers?.["content-disposition"]) ?? fallbackName;
    saveBlob(res.data, name);
  } catch (err) {
    throw new Error(await blobErrorMessage(err, "Không xuất được báo cáo, vui lòng thử lại"));
  }
}

/** "YYYY-MM" của tháng hiện tại theo giờ máy. */
export function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Bỏ dấu, chữ thường, nối "-" (khớp cách BE đặt tên file). */
export function asciiSlug(input: string): string {
  return (
    input
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "bao-cao"
  );
}

export const reportsService = {
  attendance: (classId: string, month: string, className: string) =>
    downloadReport(
      "/reports/attendance.xlsx",
      { classId, month },
      `diem-danh_${asciiSlug(className)}_${month}.xlsx`,
    ),
};

/**
 * Lấy tên file từ header Content-Disposition.
 * Ưu tiên filename* (RFC 5987, UTF-8, giữ tên tiếng Việt), sau đó filename="...".
 * BE expose header này qua CORS (exposedHeaders). Không đọc được thì trả null để dùng tên dự phòng.
 */
export function filenameFromDisposition(header: unknown): string | null {
  if (typeof header !== "string" || !header) return null;

  const star = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(header);
  if (star) {
    try {
      const name = decodeURIComponent(star[2].trim().replace(/^"|"$/g, ""));
      if (name) return sanitize(name);
    } catch {
      /* mã hoá hỏng: thử filename thường */
    }
  }

  const plain = /filename\s*=\s*"([^"]*)"|filename\s*=\s*([^;]+)/i.exec(header);
  const name = (plain?.[1] ?? plain?.[2] ?? "").trim();
  return name ? sanitize(name) : null;
}

/** Bỏ ký tự đường dẫn để tên chỉ là tên file. */
function sanitize(name: string): string {
  return name.replace(/[\\/]/g, "_");
}

import { open } from 'fs/promises';

/**
 * Kiểm chữ ký đầu file (magic bytes) theo MIME client khai báo, để không nhận
 * HTML/script/file thực thi đổi MIME hoặc đổi đuôi (SEC-05).
 */

/** Đủ cho mọi chữ ký dưới đây và cho phép kiểm văn bản thuần. */
export const FILE_HEAD_BYTES = 8192;

function startsWith(buf: Buffer, bytes: number[] | string, offset = 0) {
  const arr =
    typeof bytes === 'string' ? [...bytes].map((c) => c.charCodeAt(0)) : bytes;
  if (buf.length < offset + arr.length) return false;
  return arr.every((b, i) => buf[offset + i] === b);
}

const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const ZIP_EMPTY = [0x50, 0x4b, 0x05, 0x06];

const isOle = (b: Buffer) => startsWith(b, OLE);
const isZip = (b: Buffer) => startsWith(b, ZIP);

/**
 * Văn bản thuần: không có byte 0 và đọc được dạng UTF-8.
 * `truncated`: chỉ có phần đầu file, ký tự cuối có thể bị cắt giữa chừng.
 */
function isPlainText(head: Buffer, truncated: boolean): boolean {
  if (head.includes(0)) return false;
  const decoded = head.toString('utf8');
  const body = truncated ? decoded.slice(0, -1) : decoded;
  return !body.includes('\uFFFD');
}

const SIGNATURES: Record<
  string,
  (head: Buffer, truncated: boolean) => boolean
> = {
  'application/pdf': (b) => startsWith(b, '%PDF-'),
  'application/msword': isOle,
  'application/vnd.ms-excel': isOle,
  'application/vnd.ms-powerpoint': isOle,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    isZip,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': isZip,
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    isZip,
  'application/zip': (b) => isZip(b) || startsWith(b, ZIP_EMPTY),
  'application/x-rar-compressed': (b) => startsWith(b, 'Rar!\x1a\x07'),
  'image/jpeg': (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  'image/png': (b) =>
    startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/gif': (b) => startsWith(b, 'GIF87a') || startsWith(b, 'GIF89a'),
  'image/webp': (b) => startsWith(b, 'RIFF') && startsWith(b, 'WEBP', 8),
  'video/mp4': (b) => startsWith(b, 'ftyp', 4),
  'video/webm': (b) => startsWith(b, [0x1a, 0x45, 0xdf, 0xa3]),
  // MP3: thẻ ID3, hoặc khung MPEG audio (11 bit đồng bộ).
  'audio/mpeg': (b) =>
    startsWith(b, 'ID3') ||
    (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  'audio/wav': (b) => startsWith(b, 'RIFF') && startsWith(b, 'WAVE', 8),
  'text/plain': isPlainText,
  // CSV: văn bản UTF-8 (BOM EF BB BF đọc thành U+FEFF nên vẫn hợp lệ), không có byte 0.
  'text/csv': isPlainText,
  'application/csv': isPlainText,
};

/** MIME có chữ ký để kiểm. MIME không có trong danh sách luôn bị từ chối. */
export const SIGNATURE_MIME_TYPES = Object.keys(SIGNATURES);

/** Nội dung (phần đầu file) có khớp MIME khai báo không. */
export function matchesMimeSignature(
  mimeType: string,
  head: Buffer,
  truncated = false,
): boolean {
  const check = SIGNATURES[(mimeType || '').toLowerCase()];
  return !!check && check(head, truncated);
}

/** Đọc tối đa FILE_HEAD_BYTES byte đầu của file trên đĩa. */
export async function readFileHead(
  path: string,
): Promise<{ head: Buffer; truncated: boolean }> {
  const handle = await open(path, 'r');
  try {
    const buf = Buffer.alloc(FILE_HEAD_BYTES + 1);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    const truncated = bytesRead > FILE_HEAD_BYTES;
    return {
      head: buf.subarray(0, Math.min(bytesRead, FILE_HEAD_BYTES)),
      truncated,
    };
  } finally {
    await handle.close();
  }
}

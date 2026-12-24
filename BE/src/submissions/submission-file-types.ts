/**
 * Loại file học sinh được tải lên cho bài nộp.
 * Kiểm 3 lớp: đuôi file, MIME client gửi, và chữ ký đầu file (magic bytes),
 * để không nhận file thực thi hay HTML đổi đuôi.
 */
export const SUBMISSION_FILE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const SUBMISSION_FILE_MAX_MB = SUBMISSION_FILE_MAX_BYTES / (1024 * 1024);
/** Số file đã tải lên nhưng chưa nộp, tối đa cho một bài tập. */
export const SUBMISSION_PENDING_FILES_MAX = 10;

type Signature = 'pdf' | 'png' | 'jpeg' | 'webp' | 'heic' | 'zip' | 'ole' | 'text';

interface FileKind {
  mimes: string[];
  signature: Signature;
  /** Content-Type trả về khi tải file. */
  contentType: string;
  /** Xem trực tiếp được (ảnh, PDF); loại khác tải về. */
  inline: boolean;
}

const OCTET = 'application/octet-stream';

export const SUBMISSION_FILE_KINDS: Record<string, FileKind> = {
  pdf: { mimes: ['application/pdf'], signature: 'pdf', contentType: 'application/pdf', inline: true },
  jpg: { mimes: ['image/jpeg', 'image/jpg'], signature: 'jpeg', contentType: 'image/jpeg', inline: true },
  jpeg: { mimes: ['image/jpeg', 'image/jpg'], signature: 'jpeg', contentType: 'image/jpeg', inline: true },
  png: { mimes: ['image/png'], signature: 'png', contentType: 'image/png', inline: true },
  webp: { mimes: ['image/webp'], signature: 'webp', contentType: 'image/webp', inline: true },
  // Ảnh iPhone; một số máy gửi MIME chung chung
  heic: { mimes: ['image/heic', 'image/heif', OCTET], signature: 'heic', contentType: 'image/heic', inline: false },
  heif: { mimes: ['image/heic', 'image/heif', OCTET], signature: 'heic', contentType: 'image/heif', inline: false },
  doc: { mimes: ['application/msword', OCTET], signature: 'ole', contentType: 'application/msword', inline: false },
  docx: {
    mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip', OCTET],
    signature: 'zip',
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    inline: false,
  },
  xls: { mimes: ['application/vnd.ms-excel', OCTET], signature: 'ole', contentType: 'application/vnd.ms-excel', inline: false },
  xlsx: {
    mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip', OCTET],
    signature: 'zip',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    inline: false,
  },
  ppt: { mimes: ['application/vnd.ms-powerpoint', OCTET], signature: 'ole', contentType: 'application/vnd.ms-powerpoint', inline: false },
  pptx: {
    mimes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/zip', OCTET],
    signature: 'zip',
    contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    inline: false,
  },
  txt: { mimes: ['text/plain'], signature: 'text', contentType: 'text/plain; charset=utf-8', inline: false },
};

export const SUBMISSION_FILE_EXTENSIONS = Object.keys(SUBMISSION_FILE_KINDS);

function startsWith(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buf[offset + i] === b);
}

function ascii(s: string): number[] {
  return [...s].map((c) => c.charCodeAt(0));
}

function matchesSignature(buf: Buffer, sig: Signature): boolean {
  switch (sig) {
    case 'pdf':
      return startsWith(buf, ascii('%PDF-'));
    case 'png':
      return startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'jpeg':
      return startsWith(buf, [0xff, 0xd8, 0xff]);
    case 'webp':
      return startsWith(buf, ascii('RIFF')) && startsWith(buf, ascii('WEBP'), 8);
    case 'heic':
      return startsWith(buf, ascii('ftyp'), 4);
    case 'zip':
      return startsWith(buf, [0x50, 0x4b, 0x03, 0x04]);
    case 'ole':
      return startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case 'text': {
      // Văn bản thuần: không có byte 0 và đọc được dạng UTF-8
      const head = buf.subarray(0, 8192);
      if (head.includes(0)) return false;
      const decoded = head.toString('utf8');
      // Cho phép ký tự cuối bị cắt giữa chừng khi file dài hơn 8 KB
      const body = buf.length > head.length ? decoded.slice(0, -1) : decoded;
      return !body.includes('\uFFFD');
    }
  }
}

/** Đuôi file chữ thường, không dấu chấm; '' nếu không có. */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/**
 * Trả về đuôi file hợp lệ, hoặc null nếu loại file không được nhận.
 * Nội dung phải khớp với đuôi file.
 */
export function detectSubmissionFileKind(
  originalName: string,
  mimeType: string,
  buffer: Buffer,
): string | null {
  const ext = fileExtension(originalName);
  const kind = SUBMISSION_FILE_KINDS[ext];
  if (!kind) return null;
  if (!kind.mimes.includes((mimeType || '').toLowerCase())) return null;
  if (!matchesSignature(buffer, kind.signature)) return null;
  return ext;
}

/**
 * Multer đọc tên file theo latin1; đổi lại UTF-8 để giữ tên tiếng Việt.
 * Bỏ ký tự điều khiển và đường dẫn, giới hạn độ dài.
 */
export function cleanOriginalName(raw: string): string {
  let name = raw;
  try {
    const utf8 = Buffer.from(raw, 'latin1').toString('utf8');
    if (!utf8.includes('\uFFFD')) name = utf8;
  } catch {
    // giữ nguyên
  }
  name = [...name.replace(/[\\/]/g, '_')]
    .filter((c) => c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) !== 0x7f)
    .join('')
    .trim();
  if (name.length > 200) {
    const ext = fileExtension(name);
    name = name.slice(0, 200 - ext.length - 1) + '.' + ext;
  }
  return name || 'file';
}

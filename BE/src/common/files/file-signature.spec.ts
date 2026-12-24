import {
  FILE_HEAD_BYTES,
  SIGNATURE_MIME_TYPES,
  matchesMimeSignature,
} from './file-signature';
import { DOCUMENT_MIME_EXT } from '../../documents/documents.controller';

const b = (...parts: Array<string | number[]>) =>
  Buffer.concat(
    parts.map((p) =>
      typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p),
    ),
  );

describe('matchesMimeSignature (SEC-05)', () => {
  const ok: Array<[string, Buffer]> = [
    ['application/pdf', b('%PDF-1.7')],
    ['application/msword', b([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])],
    [
      'application/vnd.ms-excel',
      b([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    ],
    [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      b('PK\x03\x04'),
    ],
    ['application/zip', b('PK\x05\x06')],
    ['application/x-rar-compressed', b('Rar!\x1a\x07\x00')],
    ['image/jpeg', b([0xff, 0xd8, 0xff, 0xe0])],
    ['image/png', b([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ['image/gif', b('GIF87a')],
    ['image/webp', b('RIFF', [1, 2, 3, 4], 'WEBPVP8 ')],
    ['video/mp4', b([0, 0, 0, 0x18], 'ftypmp42')],
    ['video/webm', b([0x1a, 0x45, 0xdf, 0xa3])],
    ['audio/mpeg', b('ID3\x04')],
    ['audio/mpeg', b([0xff, 0xfb, 0x90])],
    ['audio/wav', b('RIFF', [1, 2, 3, 4], 'WAVEfmt ')],
    ['text/plain', Buffer.from('Xin chào các em', 'utf8')],
    ['text/csv', Buffer.from('Họ tên,Email\nAn,an@x.com\n', 'utf8')],
    ['application/csv', b([0xef, 0xbb, 0xbf], 'a,b\n')],
    ['IMAGE/PNG', b([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ];
  it.each(ok)('%s: nội dung đúng => true', (mime, buf) => {
    expect(matchesMimeSignature(mime, buf)).toBe(true);
  });

  const bad: Array<[string, Buffer]> = [
    ['application/pdf', b('<html>')],
    ['application/pdf', Buffer.alloc(0)],
    ['image/png', b('<svg onload=alert(1)>')],
    ['image/webp', b('RIFF', [1, 2, 3, 4], 'WAVE')],
    ['audio/wav', b('RIFF', [1, 2, 3, 4], 'WEBP')],
    ['application/vnd.ms-powerpoint', b('PK\x03\x04')],
    ['application/zip', b('MZ\x90\x00')],
    ['text/plain', b([0x4d, 0x5a, 0x00])],
    ['text/plain', b([0xc3, 0x28])],
    ['text/csv', b([0x4d, 0x5a, 0x00])],
    ['text/html', b('<html>')],
    ['', b('%PDF-')],
  ];
  it.each(bad)('%s: nội dung sai hoặc MIME lạ => false', (mime, buf) => {
    expect(matchesMimeSignature(mime, buf)).toBe(false);
  });

  it('text bị cắt giữa ký tự UTF-8 ở cuối phần đầu file vẫn hợp lệ', () => {
    const text = Buffer.from('ạ'.repeat(FILE_HEAD_BYTES), 'utf8');
    const head = text.subarray(0, FILE_HEAD_BYTES - 1);
    expect(matchesMimeSignature('text/plain', head, true)).toBe(true);
    expect(matchesMimeSignature('text/plain', head, false)).toBe(false);
  });

  it('mọi MIME tài liệu được phép đều có chữ ký để kiểm', () => {
    for (const mime of Object.keys(DOCUMENT_MIME_EXT)) {
      expect(SIGNATURE_MIME_TYPES).toContain(mime);
    }
  });
});

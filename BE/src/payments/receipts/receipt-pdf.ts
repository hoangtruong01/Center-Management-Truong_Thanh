import { join } from 'path';
import PDFDocument from 'pdfkit';
import { formatVnd } from '../../utils/format-vnd';
import { vnDateKey, vnTimeKey } from '../../utils/vn-time';
import { PaymentMethod } from '../schemas/payment.schema';
import type { Receipt } from './receipts.service';

const asset = (name: string) => join(__dirname, 'assets', name);

const INK = '#232B3D';
const MUTED = '#5B6478';
const LINE = '#DFE3EA';
const BRAND = '#0061FF';
const DANGER = '#C62828';

const MARGIN = 32;
const LABEL_WIDTH = 92;

const INTERNAL_NOTE = 'Biên lai nội bộ, không thay hóa đơn thuế.';

const dateText = (date: Date) => vnDateKey(date).split('-').reverse().join('/');

/** Biên lai khổ A5, font Manrope nhúng sẵn nên mở ở máy nào cũng đúng dấu tiếng Việt. */
export function renderReceiptPdf(receipt: Receipt): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A5',
    margin: MARGIN,
    info: {
      Title: `Biên lai ${receipt.receiptNo}`,
      Author: receipt.centerName,
    },
  });
  const done = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.registerFont('regular', asset('Manrope-Regular.ttf'));
  doc.registerFont('bold', asset('Manrope-Bold.ttf'));

  const left = MARGIN;
  const width = doc.page.width - 2 * MARGIN;
  const bottom = doc.page.height - MARGIN;

  /** Viết một khối chữ tại `y`, trả về `y` bên dưới khối đó. */
  const write = (
    text: string,
    y: number,
    {
      x = left,
      w = width,
      font = 'regular',
      size = 10,
      color = INK,
      align = 'left',
    }: {
      x?: number;
      w?: number;
      font?: 'regular' | 'bold';
      size?: number;
      color?: string;
      align?: 'left' | 'center' | 'right';
    } = {},
  ): number => {
    // Gộp dấu rời (chữ gõ từ máy Mac) để font hiện đúng.
    const value = text.normalize('NFC');
    doc.font(font).fontSize(size).fillColor(color);
    doc.text(value, x, y, { width: w, align });
    return doc.y;
  };
  const heightOf = (text: string, w: number, font = 'regular', size = 10) =>
    doc.font(font).fontSize(size).heightOfString(text.normalize('NFC'), {
      width: w,
    });
  const rule = (y: number) => {
    doc
      .moveTo(left, y)
      .lineTo(left + width, y)
      .lineWidth(0.8)
      .strokeColor(LINE)
      .stroke();
  };
  /** Khối cao `height` không vừa trang thì sang trang mới. */
  const fit = (y: number, height: number) => {
    if (y + height <= bottom) return y;
    doc.addPage();
    return MARGIN;
  };

  // Đầu biên lai
  const logo = 44;
  doc.image(asset('logo.png'), left, MARGIN, { fit: [logo, logo] });
  const headX = left + logo + 12;
  const headWidth = width - logo - 12;
  let y = write(receipt.centerName, MARGIN, {
    x: headX,
    w: headWidth,
    font: 'bold',
    size: 13,
  });
  const contact = [
    receipt.branchName,
    receipt.address,
    receipt.hotline && `Hotline: ${receipt.hotline}`,
  ];
  for (const line of contact) {
    if (!line) continue;
    y = write(line, y + 1, { x: headX, w: headWidth, size: 9, color: MUTED });
  }
  y = Math.max(y, MARGIN + logo) + 12;
  rule(y);

  y = write('Biên lai thu học phí', y + 14, {
    font: 'bold',
    size: 16,
    align: 'center',
  });
  y = write(`Số: ${receipt.receiptNo}`, y + 2, {
    font: 'bold',
    size: 10,
    color: BRAND,
    align: 'center',
  });
  if (receipt.refundedAmount) {
    const day = receipt.refundedAt
      ? ` ngày ${dateText(receipt.refundedAt)}`
      : '';
    y = write(`Đã hoàn ${formatVnd(receipt.refundedAmount)}${day}`, y + 6, {
      font: 'bold',
      color: DANGER,
      align: 'center',
    });
  }

  // Thông tin chung
  y += 14;
  const row = (label: string, value: string | null) => {
    if (!value) return;
    const x = left + LABEL_WIDTH;
    const w = width - LABEL_WIDTH;
    y = fit(y, heightOf(value, w, 'bold'));
    write(label, y, { w: LABEL_WIDTH - 8, color: MUTED });
    y = write(value, y, { x, w, font: 'bold' }) + 5;
  };
  const { name, code } = receipt.student;
  const isCash = receipt.method === PaymentMethod.CASH;
  row('Học sinh', name && code ? `${name} (${code})` : name || code);
  row('Hình thức', isCash ? 'Tiền mặt' : 'Chuyển khoản PayOS');
  row(
    'Thời gian',
    receipt.paidAt &&
      `${dateText(receipt.paidAt)} ${vnTimeKey(receipt.paidAt)}`,
  );
  row('Người thu', receipt.collectedBy);

  // Từng khoản
  y += 3;
  const amountWidth = 110;
  const titleWidth = width - amountWidth - 12;
  for (const item of receipt.items) {
    const height =
      heightOf(item.title, titleWidth) +
      (item.className ? heightOf(item.className, titleWidth, 'regular', 9) : 0);
    y = fit(y, height + 16);
    rule(y);
    y += 8;
    write(formatVnd(item.amount), y, {
      x: left + width - amountWidth,
      w: amountWidth,
      align: 'right',
    });
    y = write(item.title, y, { w: titleWidth });
    if (item.className) {
      y = write(item.className, y, { w: titleWidth, size: 9, color: MUTED });
    }
    y += 8;
  }

  // Tổng
  const words = `Bằng chữ: ${receipt.amountInWords}`;
  y = fit(y, 64 + heightOf(words, width, 'regular', 9));
  rule(y);
  y += 10;
  write('Số tiền', y + 3, { w: 120, font: 'bold' });
  y = write(formatVnd(receipt.amount), y, {
    x: left + 120,
    w: width - 120,
    font: 'bold',
    size: 15,
    align: 'right',
  });
  y = write(words, y + 4, { size: 9, color: MUTED });
  write(INTERNAL_NOTE, y + 8, { size: 9, color: MUTED, align: 'center' });

  doc.end();
  return done;
}

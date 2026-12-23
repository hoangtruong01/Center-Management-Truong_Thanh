import { StreamableFile, BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { vnDateKey, vnDateTime, vnTimeKey } from '../utils/vn-time';

/** Giới hạn số dòng dữ liệu của 1 file; vượt thì yêu cầu thu hẹp bộ lọc. */
export const REPORT_ROW_LIMIT = 20_000;

export const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const MONEY_FORMAT = '#,##0';
export const PERCENT_FORMAT = '0.0"%"';

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE8F0FF' },
};
const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD0D7E2' } },
  left: { style: 'thin', color: { argb: 'FFD0D7E2' } },
  bottom: { style: 'thin', color: { argb: 'FFD0D7E2' } },
  right: { style: 'thin', color: { argb: 'FFD0D7E2' } },
};

export const fill = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

export function assertRowLimit(count: number) {
  if (count > REPORT_ROW_LIMIT) {
    throw new BadRequestException(
      `Báo cáo có ${count.toLocaleString('vi-VN')} dòng, vượt giới hạn ${REPORT_ROW_LIMIT.toLocaleString('vi-VN')} dòng. Vui lòng thu hẹp bộ lọc.`,
    );
  }
}

export const REPORT_DATE_ERROR = {
  INVALID_DATE: 'INVALID_DATE',
  INVALID_DATE_RANGE: 'INVALID_DATE_RANGE',
} as const;

/**
 * Kiểm khoảng ngày YYYY-MM-DD (đã qua kiểm định dạng ở DTO):
 * ngày phải có thật trên lịch (loại 2026-02-30) và from ≤ to.
 */
export function assertDateFilter(
  from: string | undefined,
  to: string | undefined,
  labels: { from: string; to: string },
): void {
  for (const [key, label] of [
    [from, labels.from],
    [to, labels.to],
  ] as const) {
    if (key && vnDateKey(vnDateTime(key)) !== key) {
      throw new BadRequestException({
        statusCode: 400,
        code: REPORT_DATE_ERROR.INVALID_DATE,
        message: `${label} không phải ngày hợp lệ`,
      });
    }
  }
  if (from && to && from > to) {
    throw new BadRequestException({
      statusCode: 400,
      code: REPORT_DATE_ERROR.INVALID_DATE_RANGE,
      message: `${labels.from} phải trước hoặc bằng ${labels.to.toLowerCase()}`,
    });
  }
}

/** "dd/MM/yyyy HH:mm" theo giờ VN. */
export function vnDateTimeLabel(d: Date): string {
  const [y, m, day] = vnDateKey(d).split('-');
  return `${day}/${m}/${y} ${vnTimeKey(d)}`;
}

/** "dd/MM/yyyy" theo giờ VN. */
export function vnDateLabel(d: Date): string {
  const [y, m, day] = vnDateKey(d).split('-');
  return `${day}/${m}/${y}`;
}

export interface ReportMeta {
  title: string;
  /** Mỗi phần tử 1 dòng, ví dụ "Lớp: Toán 9A". */
  filters: string[];
  exportedBy: string;
  exportedAt?: Date;
}

/**
 * Ghi khối đầu trang: tên báo cáo, bộ lọc, thời điểm và người xuất.
 * Trả về số dòng kế tiếp để ghi tiêu đề cột.
 */
export function writeReportHeader(
  ws: ExcelJS.Worksheet,
  meta: ReportMeta,
  columnCount: number,
): number {
  const span = Math.max(columnCount, 4);
  let row = 1;
  const titleRow = ws.getRow(row);
  titleRow.getCell(1).value = meta.title;
  titleRow.getCell(1).font = { bold: true, size: 14, color: { argb: 'FF0061FF' } };
  ws.mergeCells(row, 1, row, span);
  row++;

  const lines = [
    meta.filters.join(' · ') || 'Không lọc',
    `Xuất lúc: ${vnDateTimeLabel(meta.exportedAt ?? new Date())} · Người xuất: ${meta.exportedBy}`,
  ];
  for (const line of lines) {
    ws.getRow(row).getCell(1).value = line;
    ws.getRow(row).getCell(1).font = { color: { argb: 'FF555555' } };
    ws.mergeCells(row, 1, row, span);
    row++;
  }
  return row + 1; // chừa 1 dòng trống
}

/** Ghi dòng tiêu đề cột, cố định khi cuộn. */
export function writeColumnHeader(
  ws: ExcelJS.Worksheet,
  rowNumber: number,
  headers: string[],
): void {
  const row = ws.getRow(rowNumber);
  headers.forEach((h, i) => {
    const cell = row.getCell(i + 1);
    cell.value = h;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  row.height = 32;
  ws.views = [{ state: 'frozen', ySplit: rowNumber }];
}

export function borderRow(row: ExcelJS.Row, columnCount: number): void {
  for (let i = 1; i <= columnCount; i++) row.getCell(i).border = THIN_BORDER;
}

export function newWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Trung tâm Trường Thành';
  wb.created = new Date();
  return wb;
}

/** Bỏ dấu, chữ thường, nối bằng "-" để đặt tên file an toàn. */
export function asciiSlug(input: string): string {
  return (
    input
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'bao-cao'
  );
}

export async function toXlsxFile(
  wb: ExcelJS.Workbook,
  filename: string,
): Promise<StreamableFile> {
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return new StreamableFile(buffer, {
    type: XLSX_MIME,
    disposition: `attachment; filename="${filename}"`,
    length: buffer.length,
  });
}

/**
 * Ngày giờ theo giờ Việt Nam (Asia/Ho_Chi_Minh, UTC+7, không có giờ mùa hè).
 *
 * Mọi phép tính "thuộc ngày nào", "mấy giờ" của nghiệp vụ trung tâm phải đi qua
 * file này thay vì Date#setHours / getDay / toISOString, vì những hàm đó phụ
 * thuộc múi giờ của máy chủ (thường là UTC khi deploy).
 *
 * Quy ước:
 * - dateKey: "YYYY-MM-DD" theo giờ VN.
 * - timeKey: "HH:mm" theo giờ VN.
 */

export const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_KEY_RE = /^(\d{1,2}):(\d{2})$/;

const pad = (n: number) => String(n).padStart(2, '0');

function toDate(input: Date | string | number): Date {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw new RangeError(`Ngày giờ không hợp lệ: ${String(input)}`);
  }
  return d;
}

/** Dời mốc thời gian để các getter UTC trả về giá trị theo giờ VN. */
function shiftToVn(d: Date): Date {
  return new Date(d.getTime() + VN_OFFSET_MS);
}

/**
 * Ngày (theo giờ VN) của một thời điểm.
 * Chuỗi "YYYY-MM-DD" được hiểu là ngày VN và giữ nguyên.
 * Chuỗi ISO có giờ (vd "2026-12-21T17:00:00.000Z") được đổi sang giờ VN trước.
 */
export function vnDateKey(input: Date | string | number): string {
  if (typeof input === 'string' && DATE_KEY_RE.test(input)) {
    return input;
  }
  const s = shiftToVn(toDate(input));
  return `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())}`;
}

/** Giờ "HH:mm" (theo giờ VN) của một thời điểm. */
export function vnTimeKey(input: Date | string | number): string {
  const s = shiftToVn(toDate(input));
  return `${pad(s.getUTCHours())}:${pad(s.getUTCMinutes())}`;
}

/**
 * Chuẩn hoá chuỗi giờ người dùng gửi lên ("7:30", "07:30") thành "HH:mm".
 * Trả về null nếu không hợp lệ (không ném lỗi: dữ liệu điểm danh offline
 * không được phép bị từ chối chỉ vì giờ sai định dạng).
 */
export function normalizeTimeKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = TIME_KEY_RE.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** Số phút tính từ 00:00 của một timeKey "HH:mm". */
export function timeKeyToMinutes(timeKey: string): number {
  const [h, m] = timeKey.split(':').map(Number);
  return h * 60 + m;
}

/** Thời điểm (Date, UTC bên trong) ứng với ngày + giờ theo giờ VN. */
export function vnDateTime(dateKey: string, timeKey = '00:00'): Date {
  const dm = DATE_KEY_RE.exec(dateKey);
  const tk = normalizeTimeKey(timeKey);
  if (!dm || !tk) {
    throw new RangeError(`Ngày/giờ không hợp lệ: ${dateKey} ${timeKey}`);
  }
  const [h, min] = tk.split(':').map(Number);
  return new Date(
    Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), h, min) -
      VN_OFFSET_MS,
  );
}

/** Khoảng [start, end] của cả một ngày theo giờ VN. */
export function vnDayRange(input: Date | string | number): {
  dateKey: string;
  start: Date;
  end: Date;
} {
  const dateKey = vnDateKey(input);
  const start = vnDateTime(dateKey);
  return { dateKey, start, end: new Date(start.getTime() + DAY_MS - 1) };
}

/** Thứ trong tuần của một dateKey: 0 = Chủ nhật, 1 = Thứ 2, ... 6 = Thứ 7. */
export function vnDayOfWeek(dateKey: string): number {
  const dm = DATE_KEY_RE.exec(dateKey);
  if (!dm) throw new RangeError(`Ngày không hợp lệ: ${dateKey}`);
  return new Date(
    Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3])),
  ).getUTCDay();
}

/** Cộng/trừ số ngày trên dateKey. */
export function addDaysToDateKey(dateKey: string, days: number): string {
  const dm = DATE_KEY_RE.exec(dateKey);
  if (!dm) throw new RangeError(`Ngày không hợp lệ: ${dateKey}`);
  const d = new Date(
    Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]) + days),
  );
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** "dd/MM/yyyy" theo giờ VN, dùng cho nội dung thông báo. */
export function formatVnDate(input: Date | string | number): string {
  const [y, m, d] = vnDateKey(input).split('-');
  return `${d}/${m}/${y}`;
}

/** "YYYY-MM" (tháng theo giờ VN) của một thời điểm. */
export function vnMonthKey(input: Date | string | number): string {
  return vnDateKey(input).slice(0, 7);
}

/**
 * Mốc 00:00 giờ VN ngày 1 của tháng (month: 1..12). Tháng ngoài khoảng được dồn sang năm
 * trước/sau (vd. month = 13 là tháng 1 năm sau), tiện tính mốc "tháng sau".
 */
export function startOfMonthVN(year: number, month: number): Date {
  return new Date(Date.UTC(year, month - 1, 1) - VN_OFFSET_MS);
}

/** Mốc 00:00 giờ VN ngày 1/1 của năm. */
export function startOfYearVN(year: number): Date {
  return startOfMonthVN(year, 1);
}

/** Năm và tháng (1..12) theo giờ VN của một thời điểm. */
export function vnYearMonth(input: Date | string | number): {
  year: number;
  month: number;
} {
  const [y, m] = vnMonthKey(input).split('-').map(Number);
  return { year: y, month: m };
}

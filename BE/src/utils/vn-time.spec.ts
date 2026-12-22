import {
  addDaysToDateKey,
  formatVnDate,
  normalizeTimeKey,
  vnDateKey,
  vnDateTime,
  vnDayOfWeek,
  vnDayRange,
  vnTimeKey,
} from './vn-time';

describe('vn-time', () => {
  describe('vnDateKey', () => {
    it('giữ nguyên chuỗi YYYY-MM-DD (quy ước khuyến nghị cho client)', () => {
      expect(vnDateKey('2026-12-22')).toBe('2026-12-22');
    });

    it('nửa đêm giờ VN gửi dạng ISO UTC (web/mobile cũ: toISOString) ra đúng ngày VN', () => {
      // 00:00 ngày 22/12 giờ VN = 17:00Z ngày 21/12
      expect(vnDateKey('2026-12-21T17:00:00.000Z')).toBe('2026-12-22');
    });

    it('12:00 giờ máy VN gửi dạng ISO (mobile sau MB-03: 05:00Z) ra đúng ngày VN', () => {
      expect(vnDateKey('2026-12-22T05:00:00.000Z')).toBe('2026-12-22');
    });

    it('nửa đêm UTC của ngày dự định (client chạy UTC) vẫn ra đúng ngày', () => {
      expect(vnDateKey('2026-12-22T00:00:00.000Z')).toBe('2026-12-22');
    });

    it('buổi 06:30 sáng giờ VN (23:30Z hôm trước) thuộc đúng ngày VN', () => {
      expect(vnDateKey(new Date('2026-12-21T23:30:00.000Z'))).toBe(
        '2026-12-22',
      );
    });

    it('ném lỗi với ngày không hợp lệ', () => {
      expect(() => vnDateKey('not-a-date')).toThrow(RangeError);
    });
  });

  it('vnTimeKey trả giờ VN', () => {
    expect(vnTimeKey(new Date('2026-12-21T23:30:00.000Z'))).toBe('06:30');
    expect(vnTimeKey(new Date('2026-12-22T11:00:00.000Z'))).toBe('18:00');
  });

  it('vnDateTime là phép ngược của vnDateKey + vnTimeKey', () => {
    const d = vnDateTime('2026-12-22', '06:30');
    expect(d.toISOString()).toBe('2026-12-21T23:30:00.000Z');
    expect(vnDateKey(d)).toBe('2026-12-22');
    expect(vnTimeKey(d)).toBe('06:30');
  });

  it('vnDayRange bao trọn 1 ngày VN', () => {
    const { dateKey, start, end } = vnDayRange('2026-12-22T05:00:00.000Z');
    expect(dateKey).toBe('2026-12-22');
    expect(start.toISOString()).toBe('2026-12-21T17:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-22T16:59:59.999Z');
  });

  it('vnDayOfWeek theo lịch VN (22/12/2026 là thứ Ba)', () => {
    expect(vnDayOfWeek('2026-12-22')).toBe(2);
    expect(vnDayOfWeek('2026-12-27')).toBe(0);
  });

  it('addDaysToDateKey qua tháng/năm', () => {
    expect(addDaysToDateKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDateKey('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('normalizeTimeKey chấp nhận H:mm, từ chối giá trị sai mà không ném lỗi', () => {
    expect(normalizeTimeKey('7:05')).toBe('07:05');
    expect(normalizeTimeKey(' 18:00 ')).toBe('18:00');
    expect(normalizeTimeKey('24:00')).toBeNull();
    expect(normalizeTimeKey('abc')).toBeNull();
    expect(normalizeTimeKey(undefined)).toBeNull();
  });

  it('formatVnDate', () => {
    expect(formatVnDate(new Date('2026-12-21T23:30:00.000Z'))).toBe(
      '22/12/2026',
    );
  });
});

import {
  addMonths,
  appliesTo,
  isExpiringSoon,
  lastPeriodOf,
  overlaps,
  statusOf,
  type ScholarshipTerm,
} from './scholarship-rules';

const term = (
  fromPeriod: string | null,
  toPeriod: string | null,
  stoppedFrom: string | null = null,
): ScholarshipTerm => ({ fromPeriod, toPeriod, stoppedFrom });

describe('Quy tắc thời hạn học bổng', () => {
  it('cộng trừ tháng qua năm', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-05', 14)).toBe('2027-07');
  });

  it('áp dụng tính cả kỳ đầu và kỳ cuối', () => {
    const t = term('2026-11', '2027-01');
    expect(
      ['2026-10', '2026-11', '2027-01', '2027-02'].map((p) => appliesTo(t, p)),
    ).toEqual([false, true, true, false]);
    expect(appliesTo(term(null, null), '2020-01')).toBe(true);
  });

  it('bị dừng thì kỳ cuối là kỳ trước đó, không kéo dài quá hạn cũ', () => {
    expect(lastPeriodOf(term('2026-01', null, '2027-01'))).toBe('2026-12');
    expect(lastPeriodOf(term('2026-01', '2026-06', '2027-01'))).toBe('2026-06');
  });

  it('trạng thái theo kỳ hiện tại', () => {
    const now = '2026-12';
    expect(statusOf(term('2026-12', '2026-12'), now)).toBe('active');
    expect(statusOf(term('2027-01', null), now)).toBe('upcoming');
    expect(statusOf(term('2026-01', '2026-11'), now)).toBe('expired');
    expect(statusOf(term('2026-01', null, '2026-12'), now)).toBe('stopped');
    // Đã có học bổng khác nối tiếp từ tháng sau: tháng này vẫn áp dụng.
    expect(statusOf(term('2026-01', null, '2027-01'), now)).toBe('active');
    // Bị bỏ trước khi tới kỳ đầu.
    expect(statusOf(term('2027-03', null, '2027-02'), now)).toBe('stopped');
  });

  it('sắp hết hạn: kỳ cuối là kỳ này hoặc kỳ sau', () => {
    const soon = (to: string | null) =>
      isExpiringSoon(term('2026-01', to), '2026-12');
    expect(
      ['2026-11', '2026-12', '2027-01', '2027-02', null].map(soon),
    ).toEqual([false, true, true, false, false]);
  });

  it('trùng thời hạn', () => {
    expect(overlaps(term('2026-01', '2026-06'), term('2026-07', null))).toBe(
      false,
    );
    expect(overlaps(term('2026-01', '2026-07'), term('2026-07', null))).toBe(
      true,
    );
    expect(overlaps(term(null, null), term('2030-01', '2030-01'))).toBe(true);
    // Học bổng đã bỏ trước khi bắt đầu không chiếm kỳ nào.
    expect(
      overlaps(term('2027-03', null, '2027-02'), term('2027-03', null)),
    ).toBe(false);
  });
});

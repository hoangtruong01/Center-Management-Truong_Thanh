import {
  addActiveTime,
  setMaintenancePeriods,
  subtractActiveTime,
} from './maintenance-periods';

describe('maintenance-periods', () => {
  afterEach(() => setMaintenancePeriods([]));

  it('không có bảo trì: cộng trừ bình thường', () => {
    expect(addActiveTime(100, 20)).toBe(120);
    expect(subtractActiveTime(120, 20)).toBe(100);
  });

  it.each([
    ['bảo trì nằm giữa', 100, 120, 260],
    ['bảo trì xong trước khi bắt đầu đếm', 180, 120, 300],
    ['bắt đầu đếm khi đang bảo trì', 140, 120, 270],
    ['hết hạn đúng lúc bật', 100, 10, 110],
    ['hết hạn trước khi bật', 50, 10, 60],
  ])('%s', (_name, from, ms, expected) => {
    setMaintenancePeriods([
      { from: 110, to: 150 },
      { from: 400, to: 500 },
    ]);
    expect(addActiveTime(from, ms)).toBe(expected);
  });

  it('đang bảo trì: hạn luôn ở sau hiện tại', () => {
    const now = Date.now();
    setMaintenancePeriods([{ from: now - 1_000, to: null }]);
    expect(addActiveTime(now - 1_500, 2_000)).toBeGreaterThan(now);
    expect(addActiveTime(now - 5_000, 2_000)).toBe(now - 3_000);
  });

  it('hai hàm khớp nhau: hạn đã tới khi và chỉ khi mốc bắt đầu không sau mốc tính ngược', () => {
    setMaintenancePeriods([
      { from: 10, to: 14 },
      { from: 20, to: 21 },
      { from: 30, to: 45 },
    ]);
    for (let from = 0; from < 60; from++) {
      for (let now = 0; now < 80; now++) {
        // Đang trong lúc bảo trì thì không quét
        if (
          [
            [10, 14],
            [20, 21],
            [30, 45],
          ].some(([a, b]) => now > a && now < b)
        )
          continue;
        expect([from, now, addActiveTime(from, 7) <= now]).toEqual([
          from,
          now,
          from <= subtractActiveTime(now, 7),
        ]);
      }
    }
  });
});

import {
  clampLeaderboardLimit,
  LEADERBOARD_DEFAULT_LIMIT,
  LEADERBOARD_MAX_LIMIT,
} from './leaderboard.dto';

describe('clampLeaderboardLimit', () => {
  it('dùng mặc định khi thiếu hoặc không hợp lệ', () => {
    for (const v of [undefined, null, '', 'abc', 0, -5, Number.NaN]) {
      expect(clampLeaderboardLimit(v)).toBe(LEADERBOARD_DEFAULT_LIMIT);
    }
  });

  it('giữ nguyên giá trị hợp lệ, nhận cả chuỗi từ query', () => {
    expect(clampLeaderboardLimit(20)).toBe(20);
    expect(clampLeaderboardLimit('20')).toBe(20);
    expect(clampLeaderboardLimit(7.9)).toBe(7);
  });

  it('kẹp về tối đa 100', () => {
    expect(clampLeaderboardLimit(101)).toBe(LEADERBOARD_MAX_LIMIT);
    expect(clampLeaderboardLimit('1000000')).toBe(LEADERBOARD_MAX_LIMIT);
  });
});

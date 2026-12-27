import { gradeAverage } from './grade-average';

describe('gradeAverage', () => {
  it.each([
    // [điểm, tối đa, thang 10, phần trăm]
    [8, 10, 8, 80],
    [0, 10, 0, 0],
    [10, 10, 10, 100],
    [8.34, 10, 8.3, 83],
    // Đúng nửa thì lên. (8.35).toFixed(1) ra "8.3" vì sai số của số thực.
    [8.35, 10, 8.4, 84],
    [57, 200, 2.9, 29],
    [0.1 + 0.2 + 0.55, 10, 0.9, 9],
    [2, 3, 6.7, 67],
  ])('%p/%p => %p và %p%%', (score, max, average10, averagePercent) => {
    expect(gradeAverage(score, max)).toEqual({ average10, averagePercent });
  });

  it('phần trăm luôn bằng 10 lần điểm thang 10', () => {
    for (let score = 0; score <= 400; score++) {
      const { average10, averagePercent } = gradeAverage(score, 400);
      expect(average10! * 10).toBeCloseTo(averagePercent!, 9);
      expect(Number.isInteger(averagePercent)).toBe(true);
    }
  });

  it('chưa có điểm thì null, không phải 0', () => {
    expect(gradeAverage(0, 0)).toEqual({
      average10: null,
      averagePercent: null,
    });
  });
});

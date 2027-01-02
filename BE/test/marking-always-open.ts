/**
 * Import đầu tiên trong các bộ test điểm danh vào buổi của ngày bất kỳ mà không kiểm giờ điểm danh:
 * giáo viên ghi lúc nào cũng được. Giờ điểm danh thật có test/attendance-windows.e2e-spec.ts.
 */
jest.mock('../src/attendance/attendance-rules', () => {
  const real = jest.requireActual<
    typeof import('../src/attendance/attendance-rules')
  >('../src/attendance/attendance-rules');
  return {
    ...real,
    markingOf: (...args: Parameters<typeof real.markingOf>) => ({
      ...real.markingOf(...args),
      state: 'open',
      nextOpenAt: null,
    }),
  };
});

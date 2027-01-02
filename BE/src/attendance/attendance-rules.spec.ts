import { setMaintenancePeriods } from '../maintenance/maintenance-periods';
import { vnDateTime, vnTimeKey } from '../utils/vn-time';
import { autoAbsentAt, markingOf, reminderDue } from './attendance-rules';

const DAY = '2027-01-04';
const at = (time: string) => vnDateTime(DAY, time);
const lesson = (from: string, to: string) => ({
  startTime: at(from),
  endTime: at(to),
});
const windows = (from: string, to: string) =>
  markingOf(lesson(from, to)).windows.map(
    (w) => `${vnTimeKey(w.opensAt)}-${vnTimeKey(w.closesAt)}`,
  );
const maintenance = (...spans: Array<[string, string]>) =>
  setMaintenancePeriods(
    spans.map(([from, to]) => ({
      from: at(from).getTime(),
      to: at(to).getTime(),
    })),
  );

describe('ATT-06: giờ điểm danh', () => {
  afterEach(() => setMaintenancePeriods([]));

  it.each([
    ['17:45', 'not_open', '18:00'],
    ['17:59', 'not_open', '18:00'],
    ['18:00', 'open', null],
    ['18:59', 'open', null],
    ['19:00', 'paused', '19:45'],
    ['19:44', 'paused', '19:45'],
    ['19:45', 'open', null],
    ['20:29', 'open', null],
    ['20:30', 'locked', null],
    ['23:00', 'locked', null],
  ])('ca 18:00 đến 20:00, lúc %s: %s', (now, state, next) => {
    const marking = markingOf(lesson('18:00', '20:00'), at(now));
    expect(marking.state).toBe(state);
    expect(marking.nextOpenAt && vnTimeKey(marking.nextOpenAt)).toBe(next);
  });

  it('ca 3 tiếng, ca 90 phút có hai lượt; ca ngắn hơn thì liền một mạch', () => {
    expect(windows('08:00', '11:00')).toEqual(['08:00-09:00', '10:45-11:30']);
    expect(windows('18:00', '19:30')).toEqual(['18:00-19:00', '19:15-20:00']);
    // Lượt 2 mở đúng lúc lượt 1 đóng.
    expect(windows('18:00', '19:15')).toEqual(['18:00-19:45']);
    expect(windows('18:00', '18:45')).toEqual(['18:00-19:15']);
    // Ca rất ngắn: không mở trước giờ học, không đóng trước khi hết 60 phút đầu.
    expect(windows('18:00', '18:10')).toEqual(['18:00-19:00']);
  });

  it('bảo trì trùng lượt nào thì lượt đó kéo dài đúng thời gian bị mất', () => {
    maintenance(['18:20', '18:30']);
    expect(windows('18:00', '20:00')).toEqual(['18:00-19:10', '19:45-20:30']);
    maintenance(['17:30', '18:20']);
    expect(windows('18:00', '20:00')).toEqual(['18:00-19:20', '19:45-20:30']);
    maintenance(['19:10', '19:40']); // giữa hai lượt
    expect(windows('18:00', '20:00')).toEqual(['18:00-19:00', '19:45-20:30']);
    maintenance(['20:10', '21:10']);
    expect(windows('18:00', '20:00')).toEqual(['18:00-19:00', '19:45-21:30']);
    expect(vnTimeKey(autoAbsentAt(lesson('18:00', '20:00')))).toBe('21:30');
  });

  it('lượt 1 kéo dài chạm lượt 2 thì nối liền; ca ngắn cộng đủ thời gian bị mất', () => {
    maintenance(['18:10', '18:55']);
    expect(windows('18:00', '20:00')).toEqual(['18:00-20:30']);
    maintenance(['18:00', '18:20']);
    expect(windows('18:00', '18:45')).toEqual(['18:00-19:35']);
  });

  it('nhắc ở phút 45 tính theo thời gian dùng được, và khi mở lượt 2', () => {
    const due = (now: string) =>
      reminderDue(lesson('18:00', '20:00'), at(now))?.round ?? null;
    expect(
      [
        '18:44',
        '18:45',
        '18:59',
        '19:00',
        '19:44',
        '19:45',
        '20:29',
        '20:30',
      ].map(due),
    ).toEqual([null, 1, 1, null, null, 2, 2, null]);
    maintenance(['18:00', '18:40']);
    expect(['18:45', '19:24', '19:25', '19:39', '19:40'].map(due)).toEqual([
      null,
      null,
      1,
      1,
      null,
    ]);
  });
});

import { vnDateTime } from '../utils/vn-time';
import {
  countTargets,
  fixedScheduleBody,
  isSameSchedule,
  scheduleNoticeTargets,
  sessionMovedBody,
} from './schedule-change';

const range = (day: string, from: string, to: string) => ({
  startTime: vnDateTime(day, from),
  endTime: vnDateTime(day, to),
});
const slot = (
  dayOfWeek: number,
  startTime = '18:00',
  endTime = '19:30',
  room = '201',
) => ({
  dayOfWeek,
  startTime,
  endTime,
  room,
});
const SAVED = vnDateTime('2027-01-18', '09:00');
const fixed = (
  before: Parameters<typeof fixedScheduleBody>[1],
  after: Parameters<typeof fixedScheduleBody>[2],
) => fixedScheduleBody('Lớp Demo 1', before, after, SAVED);

describe('NTF-21: nội dung báo đổi lịch', () => {
  it('dời một buổi: đổi ngày, chỉ đổi giờ tan, không có phòng', () => {
    const from = range('2027-01-14', '18:00', '19:30');
    expect(
      sessionMovedBody(
        'Lớp Demo 1',
        from,
        range('2027-01-16', '08:00', '09:30'),
        '201',
      ),
    ).toBe(
      'Lớp Demo 1. Buổi thứ năm 14/01 lúc 18:00 chuyển sang thứ bảy 16/01 lúc 08:00. Phòng 201.',
    );
    expect(
      sessionMovedBody(
        undefined,
        from,
        range('2027-01-17', '18:00', '19:30'),
        ' ',
      ),
    ).toBe(
      'Buổi thứ năm 14/01 lúc 18:00 chuyển sang chủ nhật 17/01 lúc 18:00.',
    );
    expect(
      sessionMovedBody(
        'Lớp Demo 1',
        from,
        range('2027-01-14', '18:00', '20:00'),
      ),
    ).toBe(
      'Lớp Demo 1. Buổi thứ năm 14/01 lúc 18:00 đổi giờ tan từ 19:30 thành 20:00.',
    );
  });

  it('đổi lịch cố định: ngày, giờ, giờ tan, phòng, thêm mới, bỏ hết', () => {
    const old = [slot(2), slot(4)];
    expect(fixed(old, [slot(3), slot(1)])).toBe(
      'Lớp Demo 1. Từ 18/01/2027 học thứ hai, thứ tư lúc 18:00 (trước là thứ ba, thứ năm lúc 18:00). Phòng 201.',
    );
    expect(fixed(old, [slot(2, '18:00', '20:00'), slot(4)])).toBe(
      'Lớp Demo 1. Từ 18/01/2027 học thứ ba từ 18:00 đến 20:00; thứ năm từ 18:00 đến 19:30 (trước là thứ ba, thứ năm từ 18:00 đến 19:30). Phòng 201.',
    );
    expect(
      fixed(old, [
        slot(2, '18:00', '19:30', '202'),
        slot(4, '18:00', '19:30', '202'),
      ]),
    ).toBe(
      'Lớp Demo 1. Từ 18/01/2027 học thứ ba, thứ năm lúc 18:00 (trước là thứ ba, thứ năm lúc 18:00 phòng 201). Phòng 202.',
    );
    expect(fixed(old, [slot(0, '8:00', '9:30', '102'), slot(4)])).toBe(
      'Lớp Demo 1. Từ 18/01/2027 học thứ năm lúc 18:00 phòng 201; chủ nhật lúc 08:00 phòng 102 (trước là thứ ba, thứ năm lúc 18:00 phòng 201).',
    );
    expect(fixed([], [slot(2)])).toBe(
      'Lớp Demo 1. Từ 18/01/2027 học thứ ba lúc 18:00. Phòng 201.',
    );
    expect(fixed([slot(2)], [])).toBe(
      'Lớp Demo 1. Từ 18/01/2027 lớp không còn lịch học cố định (trước là thứ ba lúc 18:00). Trung tâm sẽ báo lịch mới.',
    );
  });

  it('khác thứ tự, cách viết giờ, khoảng trắng thì không phải là đổi lịch', () => {
    const a = [slot(2, '08:00', '09:30'), slot(4)];
    expect(isSameSchedule(a, [slot(4), slot(2, '8:00', '9:30', ' 201 ')])).toBe(
      true,
    );
    expect(isSameSchedule([], undefined)).toBe(true);
    expect(isSameSchedule(a, [slot(4), slot(2, '08:00', '09:30', '202')])).toBe(
      false,
    );
    expect(isSameSchedule(a, [slot(4)])).toBe(false);
  });

  it('đếm người: phụ huynh có hai con là một người', () => {
    expect(
      countTargets(
        scheduleNoticeTargets(
          [
            { userId: 'an', studentId: 'an' },
            { userId: 'ph', studentId: 'an' },
            { userId: 'binh', studentId: 'binh' },
            { userId: 'ph', studentId: 'binh' },
          ],
          'gv',
        ),
      ),
    ).toEqual({ total: 4, students: 2, parents: 1, teachers: 1 });
  });
});

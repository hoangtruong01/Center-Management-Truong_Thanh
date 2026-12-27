import { ConflictException, Logger } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { NOT_ARCHIVED } from '../common/archive/archive';
import { sameId } from '../common/authz';
import { formatVnDate, vnTimeKey } from '../utils/vn-time';
import { isDuplicateKeyError } from '../utils/mongo-errors';
import { SessionStatus, SessionType } from './dto/create-session.dto';
import {
  FixedScheduleClass,
  SlottedSession,
  TimeRange,
  heldSlotsOf,
  holdsSlot,
  staysInSlot,
} from './fixed-schedule';
import type { Session, SessionDocument } from './schemas/session.schema';

/**
 * Buổi thường dời khỏi ô lịch cố định thì ô cũ cần một buổi nghỉ "Đã dời sang ...", không thì
 * web và mobile dựng lại ô đó như vẫn học. Buổi nghỉ trỏ về buổi đã dời bằng `oldSlotOf`.
 * GV dời giờ phải chờ admin duyệt: trong lúc chờ, lớp vẫn học ở giờ đã duyệt (`moveRequest`).
 */
const logger = new Logger('MovedSlots');
const SYNC_MAX_PASSES = 5;

export const SESSION_MOVED = 'SESSION_MOVED';
export const OLD_SLOT_RESTORED = 'SESSION_OLD_SLOT_RESTORED';

type MovedSession = SlottedSession &
  Pick<
    Session,
    | 'classId'
    | 'type'
    | 'status'
    | 'cancelReason'
    | 'archivedAt'
    | 'moveRequest'
  >;

export const isRegular = (session: { type?: SessionType | null }): boolean =>
  (session.type ?? SessionType.Regular) === SessionType.Regular;

/**
 * Các ô cố định không cần dựng lại vì đã có buổi thường này (kể cả buổi đã nghỉ, buổi xê dịch
 * trong ô). GV xin dời mà chưa duyệt thì giữ cả ô của giờ đã duyệt.
 */
export const slotsTakenBy = (
  cls: FixedScheduleClass,
  session: SlottedSession &
    Partial<Pick<Session, 'type' | 'status' | 'moveRequest'>>,
): TimeRange[] =>
  [
    session,
    ...(session.status === SessionStatus.Pending && session.moveRequest
      ? [session.moveRequest]
      : []),
  ]
    .filter(isRegular)
    .flatMap((place) => heldSlotsOf(cls, place));

const whenOf = (startTime: Date) =>
  `${vnTimeKey(startTime)} ngày ${formatVnDate(startTime)}`;

/** Buổi đã dời còn mở: chưa nghỉ (chờ duyệt vẫn là mở), chưa lưu trữ, chưa đổi sang lớp khác. */
const isOpen = (
  session: Pick<MovedSession, 'classId' | 'status' | 'archivedAt'>,
  classId: unknown,
) =>
  session.status !== SessionStatus.Cancelled &&
  !session.archivedAt &&
  sameId(session.classId, classId);

/** Lý do nghỉ hiện ở ô cũ, theo tình trạng hiện tại của buổi đã dời. */
export function movedReason(
  session: Pick<MovedSession, 'startTime' | 'status' | 'cancelReason'>,
): string {
  if (session.status === SessionStatus.Cancelled) {
    return session.cancelReason ?? '';
  }
  if (session.status === SessionStatus.Pending) {
    return 'Đã dời, đang chờ duyệt giờ mới';
  }
  return `Đã dời sang ${whenOf(session.startTime)}`;
}

/**
 * Chặn khôi phục ô cũ khi buổi đã dời còn mở (409 SESSION_MOVED), không thì lớp học cả hai giờ.
 * `slot` là buổi đang khôi phục; không có `oldSlotOf` thì không phải ô cũ của buổi nào.
 */
export async function assertNotMoved(
  model: Model<SessionDocument>,
  slot: { oldSlotOf?: unknown; classId?: unknown },
): Promise<void> {
  const seen = new Set<string>();
  let next = slot.oldSlotOf;
  while (next && !seen.has(String(next))) {
    seen.add(String(next));
    const session = await model
      .findById(next)
      .select('classId startTime status archivedAt +oldSlotOf')
      .lean<Pick<
        Session,
        'classId' | 'startTime' | 'status' | 'archivedAt' | 'oldSlotOf'
      > | null>()
      .exec();
    if (!session) return;
    if (isOpen(session, slot.classId)) {
      const pending = session.status === SessionStatus.Pending;
      throw new ConflictException({
        statusCode: 409,
        code: SESSION_MOVED,
        message: `Buổi này đã dời sang ${whenOf(session.startTime)}${pending ? ' (đang chờ duyệt)' : ''}. Hãy dời buổi đó về.`,
        movedToSessionId: String(next),
      });
    }
    // Buổi nghỉ ở ô cũ cũng có thể bị dời đi: lần theo tới buổi thật.
    next = session.oldSlotOf;
  }
}

/**
 * Chặn mở lại buổi đã dời khi ô cũ của nó đã được khôi phục thành buổi thật và còn mở (409
 * SESSION_OLD_SLOT_RESTORED), không thì lớp học cả hai giờ.
 */
export async function assertOldSlotNotRestored(
  model: Model<SessionDocument>,
  session: { _id: unknown; classId?: unknown },
): Promise<void> {
  const restored = await model
    .findOne({
      restoredSlotOf: session._id,
      classId: session.classId,
      status: { $ne: SessionStatus.Cancelled },
      ...NOT_ARCHIVED,
    })
    .select('startTime')
    .lean()
    .exec();
  if (!restored) return;
  throw new ConflictException({
    statusCode: 409,
    code: OLD_SLOT_RESTORED,
    message: `Buổi này đã được xếp học lại lúc ${whenOf(restored.startTime)}. Hãy cho nghỉ buổi đó trước khi mở lại buổi này.`,
    sessionId: String(restored._id),
  });
}

/** Ghi buổi nghỉ ở các ô không còn buổi thường nào khác của lớp giữ (kể cả buổi đã nghỉ). */
export async function addMovedSlots(
  model: Model<SessionDocument>,
  cls: FixedScheduleClass,
  slots: TimeRange[],
  moved: {
    sessionId: Types.ObjectId;
    classId: unknown;
    teacherId?: unknown;
    reason: string;
    by: string;
  },
): Promise<void> {
  const by = new Types.ObjectId(moved.by);
  for (const { startTime, endTime } of slots) {
    const others = await model
      .find({
        _id: { $ne: moved.sessionId },
        classId: moved.classId,
        type: SessionType.Regular,
        startTime: { $lt: endTime },
        endTime: { $gt: startTime },
        ...NOT_ARCHIVED,
      })
      .select('startTime endTime fixedStart')
      .lean<SlottedSession[]>()
      .exec();
    if (others.some((s) => holdsSlot(cls, s, { startTime, endTime }))) continue;
    try {
      await new model({
        classId: moved.classId,
        teacherId: moved.teacherId,
        startTime,
        endTime,
        type: SessionType.Regular,
        status: SessionStatus.Cancelled,
        cancelReason: moved.reason,
        cancelledAt: new Date(),
        cancelledBy: by,
        createdBy: by,
        oldSlotOf: moved.sessionId,
      }).save();
    } catch (error) {
      // Yêu cầu dời song song vừa ghi buổi nghỉ cho đúng ô này.
      if (!isDuplicateKeyError(error)) throw error;
    }
  }
}

/**
 * Cho các buổi nghỉ khớp với tình trạng hiện tại của buổi đã dời: gỡ khi buổi đã về lại ô cũ
 * (hoặc chưa rời đi: bước dời bị lỗi, còn chờ duyệt), còn lại thì cập nhật lý do và
 * `movedToSessionId` (null khi buổi đã dời không còn mở).
 * Luôn đọc lại buổi nên gọi sau mọi thay đổi đều đúng, kể cả khi nhiều người dời cùng lúc: gỡ xong
 * mà buổi vừa bị dời tiếp thì ghi lại buổi nghỉ và xét lại từ đầu.
 * Lỗi chỉ ghi log: buổi thật vẫn còn, buổi đang mở luôn được ưu tiên hiện hơn buổi nghỉ cùng ô.
 */
export async function syncMovedSlots(
  model: Model<SessionDocument>,
  sessionId: Types.ObjectId | string,
): Promise<void> {
  const id = new Types.ObjectId(String(sessionId));
  try {
    for (let pass = 0; pass < SYNC_MAX_PASSES; pass++) {
      if (await syncOnce(model, id)) return;
    }
  } catch (error) {
    logger.warn(
      `Không cập nhật được ô cũ của buổi ${String(sessionId)}: ${(error as Error).message}`,
    );
  }
}

/** Ô cũ không cần buổi nghỉ nữa: buổi đã về lại ô, hoặc chưa rời đi. */
function isBack(
  session: MovedSession | null,
  slot: TimeRange & { classId?: unknown },
): boolean {
  if (!session || !sameId(session.classId, slot.classId)) return false;
  // Về lại ô cũ dưới dạng học bù hay kiểm tra thì không giữ được ô.
  const stays = (at: SlottedSession & { type?: SessionType }) =>
    (at.type ?? SessionType.Regular) === SessionType.Regular &&
    staysInSlot(at, slot);
  // GV xin dời mà chưa duyệt: buổi vẫn ở giờ đã duyệt.
  if (session.moveRequest) return stays(session.moveRequest);
  return (
    !session.archivedAt &&
    session.status !== SessionStatus.Pending &&
    stays(session)
  );
}

/** Trả false khi buổi vừa đổi giữa chừng, cần xét lại. */
async function syncOnce(
  model: Model<SessionDocument>,
  oldSlotOf: Types.ObjectId,
): Promise<boolean> {
  const load = () =>
    model
      .findById(oldSlotOf)
      .select(
        'classId type startTime endTime fixedStart status cancelReason archivedAt +moveRequest',
      )
      .lean<MovedSession | null>()
      .exec();
  const linked = await model
    .find({ oldSlotOf, status: SessionStatus.Cancelled })
    .select('classId startTime endTime cancelReason movedToSessionId')
    .lean()
    .exec();
  if (linked.length === 0) return true;
  const session = await load();
  for (const slot of linked) {
    // Kèm oldSlotOf: ô vừa được khôi phục thành buổi thật thì không đụng vào.
    const target = { _id: slot._id, oldSlotOf };
    if (isBack(session, slot)) {
      const removed = await model.collection.findOneAndDelete(target);
      if (removed && !isBack(await load(), slot)) {
        try {
          await model.collection.insertOne(removed);
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
        }
        return false;
      }
      continue;
    }
    // Buổi đã dời bị xoá, lưu trữ hoặc sang lớp khác: ô cũ vẫn nghỉ, nhưng không chỉ tới giờ
    // học không còn của lớp.
    const gone =
      !session || session.archivedAt || !sameId(session.classId, slot.classId);
    const cancelReason = gone ? '' : movedReason(session);
    const movedToSessionId =
      session && isOpen(session, slot.classId) ? oldSlotOf : null;
    if (
      cancelReason !== (slot.cancelReason ?? '') ||
      !!movedToSessionId !== !!slot.movedToSessionId
    ) {
      await model.updateOne(target, { cancelReason, movedToSessionId }).exec();
    }
  }
  return true;
}

/** Như syncMovedSlots, cho cả lớp: dùng sau khi huỷ hàng loạt buổi của lớp. */
export async function syncClassMovedSlots(
  model: Model<SessionDocument>,
  classId: Types.ObjectId | string,
): Promise<void> {
  try {
    const moved = await model
      .distinct('movedToSessionId', {
        classId: new Types.ObjectId(String(classId)),
        movedToSessionId: { $ne: null },
      })
      .exec();
    for (const id of moved) await syncMovedSlots(model, String(id));
  } catch (error) {
    logger.warn(
      `Không cập nhật được ô cũ của lớp ${String(classId)}: ${(error as Error).message}`,
    );
  }
}

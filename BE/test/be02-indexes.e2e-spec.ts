/**
 * Index thêm trong BE-02 (Message, Feedback) được `npm run db:indexes -- --all` tạo đủ,
 * và unique index của Feedback được kiểm trùng trước khi tạo.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Connection, Types } from 'mongoose';
import { syncIndexes } from '../src/scripts/sync-indexes';

describe('Index BE-02 qua db:indexes --all (e2e)', () => {
  let mongo: MongoMemoryServer;
  const connections: Connection[] = [];
  const open = async (db: string) => {
    const c = await mongoose
      .createConnection(mongo.getUri(db), { autoIndex: false })
      .asPromise();
    connections.push(c);
    return c;
  };

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
  }, 120000);

  afterAll(async () => {
    for (const c of connections) await c.close();
    if (mongo) await mongo.stop();
  });

  it('Database trống: tạo index tin nhắn và unique index đánh giá', async () => {
    const connection = await open('be02-empty');
    const results = await syncIndexes(connection, {
      checkOnly: false,
      all: true,
    });
    expect(results.filter((r) => r.error || r.duplicates.length)).toEqual([]);

    const messages = await connection.db!.collection('messages').indexes();
    const byName = (name: string) => messages.find((i) => i.name === name);
    expect(byName('msg_pair_time')?.key).toEqual({
      senderId: 1,
      receiverId: 1,
      createdAt: -1,
    });
    expect(byName('msg_unread')?.key).toEqual({
      receiverId: 1,
      isRead: 1,
      senderId: 1,
    });

    const feedbacks = await connection.db!.collection('feedbacks').indexes();
    const uniq = feedbacks.find((i) => i.name === 'uniq_submitted_feedback');
    expect(uniq?.unique).toBe(true);
    expect(uniq?.partialFilterExpression).toEqual({
      status: 'submitted',
      classId: { $exists: true },
      evaluationPeriodId: { $exists: true },
    });
  });

  it('Không kèm --all vẫn tạo index tự xoá phiên đăng nhập hết hạn', async () => {
    const connection = await open('dat08-default');
    await syncIndexes(connection, { checkOnly: false });
    const indexes = await connection.db!.collection('refresh_tokens').indexes();
    expect(indexes.find((i) => i.key.expiresAt === 1)?.expireAfterSeconds).toBe(
      0,
    );
  });

  it('Đánh giá trùng: báo nhóm trùng, không tạo index cho Feedback, các model khác vẫn tạo', async () => {
    const connection = await open('be02-dup');
    const row = {
      studentId: new Types.ObjectId(),
      teacherId: new Types.ObjectId(),
      classId: new Types.ObjectId(),
      evaluationPeriodId: new Types.ObjectId(),
      rating: 5,
      status: 'submitted',
    };
    await connection
      .db!.collection('feedbacks')
      .insertMany([{ ...row }, { ...row }]);

    const results = await syncIndexes(connection, {
      checkOnly: false,
      all: true,
    });
    const fb = results.find((r) => r.modelName === 'Feedback');
    expect(fb?.duplicates.map((d) => d.indexName)).toEqual([
      'uniq_submitted_feedback',
    ]);
    expect(fb?.created).toBe(false);
    const names = (await connection.db!.collection('feedbacks').indexes()).map(
      (i) => i.name,
    );
    expect(names).not.toContain('uniq_submitted_feedback');

    const msg = results.find((r) => r.modelName === 'Message');
    expect(msg?.created).toBe(true);
  });
});

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import * as bcrypt from 'bcrypt';
import { getModelToken } from '@nestjs/mongoose';
import { User, UserDocument } from '../src/users/schemas/user.schema';
import {
  ClassEntity,
  ClassDocument,
} from '../src/classes/schemas/class.schema';
import {
  EvaluationPeriod,
  EvaluationPeriodDocument,
} from '../src/feedback/schemas/evaluation-period.schema';
import { UserRole } from '../src/common/enums/role.enum';
import { UserStatus } from '../src/common/enums/user-status.enum';

describe('Feedback API (e2e)', () => {
  let app: INestApplication;
  let mongo: MongoMemoryServer;
  let adminToken: string;
  let teacherToken: string;
  let studentToken: string;
  let teacherId: string;
  let studentId: string;
  let classId: string;
  let periodId: string;
  const teacherIds: string[] = [];

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    const uri = mongo.getUri();
    process.env.MONGODB_URI = uri;
    process.env.JWT_SECRET = 'test-secret';
    process.env.REFRESH_JWT_SECRET = 'test-refresh';
    process.env.JWT_EXPIRES_IN = '15m';
    process.env.REFRESH_EXPIRES_IN = '7d';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    // Seed test users
    const userModel = app.get<typeof mongoose.Model<UserDocument>>(
      getModelToken(User.name),
    );
    const classModel = app.get<typeof mongoose.Model<ClassDocument>>(
      getModelToken(ClassEntity.name),
    );

    const password = 'Test123!';
    const users = await userModel.create([
      {
        name: 'Admin User',
        email: 'admin@feedback-test.com',
        passwordHash: await bcrypt.hash(password, 10),
        role: UserRole.Admin,
        status: UserStatus.Active,
      },
      {
        name: 'Teacher User',
        email: 'teacher@feedback-test.com',
        passwordHash: await bcrypt.hash(password, 10),
        role: UserRole.Teacher,
        status: UserStatus.Active,
      },
      {
        name: 'Student User',
        email: 'student@feedback-test.com',
        passwordHash: await bcrypt.hash(password, 10),
        role: UserRole.Student,
        status: UserStatus.Active,
      },
    ]);

    teacherId = users[1]._id.toString();
    studentId = users[2]._id.toString();

    // Create a class
    const classDoc = await classModel.create({
      name: 'Test Class',
      subject: 'Math',
      teacherId: users[1]._id,
      studentIds: [users[2]._id],
    });
    classId = classDoc._id.toString();

    // HS học thêm 2 lớp của 2 GV khác: mỗi lượt đánh giá là 1 (GV, lớp, đợt) riêng.
    const extraTeachers = await userModel.create(
      [2, 3].map((i) => ({
        name: `Teacher ${i}`,
        email: `teacher${i}@feedback-test.com`,
        passwordHash: users[1].passwordHash,
        role: UserRole.Teacher,
        status: UserStatus.Active,
      })),
    );
    await classModel.create(
      extraTeachers.map((t, i) => ({
        name: `Class ${i + 2}`,
        subject: 'Math',
        teacherId: t._id,
        studentIds: [users[2]._id],
      })),
    );
    teacherIds.push(teacherId, ...extraTeachers.map((t) => t._id.toString()));

    const day = 24 * 60 * 60 * 1000;
    const period = await app
      .get<typeof mongoose.Model<EvaluationPeriodDocument>>(getModelToken(EvaluationPeriod.name))
      .create({
        name: 'Đợt test',
        startDate: new Date(Date.now() - day),
        endDate: new Date(Date.now() + day),
        status: 'active',
        createdBy: users[0]._id,
      });
    periodId = period._id.toString();

    // Login and get tokens
    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@feedback-test.com', password: 'Test123!' });
    adminToken = adminLogin.body.accessToken;

    const teacherLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'teacher@feedback-test.com', password: 'Test123!' });
    teacherToken = teacherLogin.body.accessToken;

    const studentLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'student@feedback-test.com', password: 'Test123!' });
    studentToken = studentLogin.body.accessToken;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (mongo) await mongo.stop();
  });

  describe('POST /feedback', () => {
    it('student should submit feedback for teacher', async () => {
      const res = await request(app.getHttpServer())
        .post('/feedback')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          teacherId: teacherId,
          evaluationPeriodId: periodId,
          rating: 5,
          comment: 'Giáo viên giảng dạy rất tốt, dễ hiểu!',
        })
        .expect(201);

      expect(res.body.rating).toBe(5);
      expect(res.body.teacherId).toBe(teacherId);
      expect(res.body.classId).toBe(classId);
    });

    it('student should submit feedback with different ratings', async () => {
      const res = await request(app.getHttpServer())
        .post('/feedback')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          teacherId: teacherIds[1],
          evaluationPeriodId: periodId,
          rating: 4,
          comment: 'Nội dung bài học hay',
        })
        .expect(201);

      expect(res.body.rating).toBe(4);
    });

    it('student should submit feedback without comment', async () => {
      const res = await request(app.getHttpServer())
        .post('/feedback')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          teacherId: teacherIds[2],
          evaluationPeriodId: periodId,
          rating: 3,
        })
        .expect(201);

      expect(res.body.rating).toBe(3);
    });

    it('feedback is anonymous by default', async () => {
      const res = await request(app.getHttpServer())
        .get(`/feedback?teacherId=${teacherId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(res.body[0].anonymous).toBe(true);
    });

    it('student cannot rate the same teacher twice in a period', async () => {
      const res = await request(app.getHttpServer())
        .post('/feedback')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ teacherId, evaluationPeriodId: periodId, rating: 1 })
        .expect(400);
      expect(res.body.code).toBe('FEEDBACK_ALREADY_SUBMITTED');
    });
  });

  describe('GET /feedback', () => {
    it('admin should see all feedback', async () => {
      const res = await request(app.getHttpServer())
        .get('/feedback')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThanOrEqual(3);
    });

    it('teacher cannot list raw feedback (admin only)', async () => {
      await request(app.getHttpServer())
        .get('/feedback')
        .set('Authorization', `Bearer ${teacherToken}`)
        .expect(403);
    });

    it('should filter by teacherId', async () => {
      const res = await request(app.getHttpServer())
        .get(`/feedback?teacherId=${teacherId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      res.body.forEach((f: any) => {
        expect(f.teacherId._id).toBe(teacherId);
      });
    });
  });
  // Note: GET /feedback/:id, PATCH /feedback/:id, and DELETE /feedback/:id endpoints don't exist
});

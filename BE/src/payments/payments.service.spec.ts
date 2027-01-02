/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { PaymentsService } from './payments.service';
import { PayosGateway } from './gateways/payos.gateway';
import { PaymentMethod, PaymentStatus } from './schemas/payment.schema';
import { UserRole } from '../common/enums/role.enum';
import { AccessPolicyService } from '../common/authz/access-policy.service';

const ORIGINAL_ENV = { ...process.env };

/** Giả lập Mongoose Query: vừa await được, vừa gọi chuỗi .sort/.lean/... */
function query<T>(value: T): any {
  const q: any = {
    sort: () => q,
    select: () => q,
    populate: () => q,
    lean: async () => value,
    exec: async () => value,
    then: (resolve: (v: T) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(value).then(resolve, reject),
  };
  return q;
}

function buildService() {
  // Model vừa gọi static (find, updateOne...) vừa khởi tạo được bằng `new`
  const saveMock = jest.fn(async function (this: any) {
    return this;
  });
  const paymentModel: any = jest.fn(function (this: any, doc: any) {
    Object.assign(this, { _id: new Types.ObjectId(), ...doc, save: saveMock });
  });
  Object.assign(paymentModel, {
    // Mặc định: không có giao dịch SUCCESS nào khác trên cùng khoản phí
    find: jest.fn(() => query([])),
    findById: jest.fn(),
    findOne: jest.fn(),
    exists: jest.fn(async () => ({ _id: 'x' })),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(async () => ({ modifiedCount: 1 })),
    updateMany: jest.fn(async () => ({ modifiedCount: 1 })),
  });
  const transactionModel: any = jest.fn();
  const userModel: any = {
    findById: jest.fn(),
    findOne: jest.fn(),
    // Tra phụ huynh của học sinh khi gửi thông báo (BE-17); mặc định không có ai
    find: jest.fn(() => query([])),
  };
  const notifications: any = { createOnce: jest.fn(async () => true) };
  const branchModel: any = { findById: jest.fn() };
  const paymentRequestsService: any = {
    markAsPaid: jest.fn(async () => undefined),
    validateRequestsForPayment: jest.fn(),
    isPaymentStale: jest.fn(async () => false),
    findRequestsPaidBy: jest.fn(async () => []),
    findDueRequests: jest.fn(async () => []),
    finishRelease: jest.fn(async () => undefined),
  };
  const gatewayFactory: any = { getByMethod: jest.fn() };
  const emitMock = jest.fn();
  const toMock = jest.fn().mockReturnValue({ emit: emitMock });
  const chatGateway: any = { server: { to: toMock } };
  const payosGateway: any = {
    isConfigured: true,
    verifyWebhook: jest.fn(),
    getPaymentLink: jest.fn(),
    cancelPaymentLink: jest.fn(async () => undefined),
  };

  transactionModel.mockImplementation(() => ({
    save: jest.fn(async () => undefined),
  }));

  // Bộ kiểm quyền thật (SEC-04), dùng chung userModel giả; lớp học không dùng trong payments.
  const classModel: any = { aggregate: jest.fn() };
  const authz = new AccessPolicyService(userModel, classModel);

  const receiptNumbers: any = { ensure: jest.fn(async () => null) };

  const service = new PaymentsService(
    paymentModel,
    transactionModel,
    userModel,
    branchModel,
    paymentRequestsService,
    gatewayFactory,
    chatGateway,
    payosGateway,
    authz,
    notifications,
    {} as any, // RevenueService: không dùng trong các test này
    {} as any, // TuitionNoticesService: không dùng trong các test này
    receiptNumbers,
  );

  return {
    service,
    notifications,
    paymentModel,
    transactionModel,
    userModel,
    paymentRequestsService,
    gatewayFactory,
    payosGateway,
    toMock,
    emitMock,
    saveMock,
  };
}

function makePayment(overrides: Record<string, unknown> = {}): any {
  return {
    _id: new Types.ObjectId(),
    requestIds: [new Types.ObjectId()],
    paidBy: new Types.ObjectId(),
    studentId: new Types.ObjectId(),
    amount: 1_500_000,
    method: PaymentMethod.PAYOS,
    status: PaymentStatus.PENDING,
    vnpTxnRef: 'PAYOS_1766000000000123',
    returnPlatform: 'web',
    ...overrides,
  };
}

function mockParentChildren(userModel: any, childIds: string[]) {
  userModel.findById.mockReturnValue({
    lean: jest.fn(async () => ({
      childrenIds: childIds,
      childEmail: undefined,
    })),
  });
}

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

// ============================================================
describe('PaymentsService.findByUser', () => {
  let ctx: ReturnType<typeof buildService>;
  beforeEach(() => {
    ctx = buildService();
  });

  it('returns parent payment history by paidBy and child studentId', async () => {
    const parentId = new Types.ObjectId().toString();
    const childId = new Types.ObjectId().toString();

    ctx.userModel.findById.mockReturnValue({
      lean: jest.fn(async () => ({
        _id: parentId,
        childEmail: 'child@example.com',
        childrenIds: [],
      })),
    });
    ctx.userModel.findOne.mockReturnValue({
      lean: jest.fn(async () => ({
        _id: new Types.ObjectId(childId),
        email: 'child@example.com',
      })),
    });

    const sortedPayments = [{ _id: 'p1' }];
    const sortMock = jest.fn(async (_order: unknown) => sortedPayments);
    ctx.paymentModel.find.mockReturnValue({ sort: sortMock });

    const result = await ctx.service.findByUser(parentId, 'parent');

    expect(result).toEqual(sortedPayments);
    const query = ctx.paymentModel.find.mock.calls[0][0];
    expect(query.$or).toHaveLength(2);
    expect(query.$or[0].paidBy.toString()).toBe(parentId);
    expect(query.$or[1].studentId.$in[0].toString()).toBe(childId);
    expect(sortMock).toHaveBeenCalledWith({ createdAt: -1 });
  });

  it('falls back to paidBy-only query when parent has no linked child', async () => {
    const parentId = new Types.ObjectId().toString();
    mockParentChildren(ctx.userModel, []);
    ctx.paymentModel.find.mockReturnValue({ sort: jest.fn(async () => []) });

    await ctx.service.findByUser(parentId, 'parent');

    const query = ctx.paymentModel.find.mock.calls[0][0];
    expect(query.$or).toHaveLength(1);
  });

  it('keeps student behavior unchanged', async () => {
    const studentId = new Types.ObjectId().toString();
    ctx.paymentModel.find.mockReturnValue({
      sort: jest.fn(async () => [{ _id: 'p-student' }]),
    });

    const result = await ctx.service.findByUser(studentId, 'student');

    expect(result).toEqual([{ _id: 'p-student' }]);
    expect(ctx.paymentModel.find).toHaveBeenCalledWith({
      studentId: new Types.ObjectId(studentId),
    });
  });
});

// ============================================================
describe('PaymentsService.createPayment (SEC-01)', () => {
  let ctx: ReturnType<typeof buildService>;
  beforeEach(() => {
    ctx = buildService();
  });

  it('rejects FAKE method when ENABLE_FAKE_PAYMENT is not set', async () => {
    delete process.env.ENABLE_FAKE_PAYMENT;
    await expect(
      ctx.service.createPayment(
        { requestIds: [new Types.ObjectId().toString()], method: 'FAKE' },
        new Types.ObjectId().toString(),
        UserRole.Student,
        '127.0.0.1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      ctx.paymentRequestsService.validateRequestsForPayment,
    ).not.toHaveBeenCalled();
  });

  it('rejects FAKE method in production even if the flag is on', async () => {
    process.env.ENABLE_FAKE_PAYMENT = 'true';
    process.env.NODE_ENV = 'production';
    await expect(
      ctx.service.createPayment(
        { requestIds: [new Types.ObjectId().toString()], method: 'FAKE' },
        new Types.ObjectId().toString(),
        UserRole.Student,
        '127.0.0.1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('forbids a parent from paying for a student who is not their child', async () => {
    mockParentChildren(ctx.userModel, [new Types.ObjectId().toString()]);
    await expect(
      ctx.service.createPayment(
        {
          requestIds: [new Types.ObjectId().toString()],
          method: 'PAYOS',
          studentId: new Types.ObjectId().toString(),
        },
        new Types.ObjectId().toString(),
        UserRole.Parent,
        '127.0.0.1',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      ctx.paymentRequestsService.validateRequestsForPayment,
    ).not.toHaveBeenCalled();
  });

  it('refuses a new payment and records the old one when PayOS says the old link was already paid', async () => {
    const studentId = new Types.ObjectId().toString();
    const requestId = new Types.ObjectId().toString();
    const old = makePayment({ amount: 500_000 });

    ctx.paymentRequestsService.validateRequestsForPayment.mockImplementation(
      async () => ({ requests: [{}], totalAmount: 500_000 }),
    );
    ctx.paymentModel.find.mockImplementationOnce(() => query([old]));
    ctx.payosGateway.getPaymentLink.mockImplementation(async () => ({
      status: 'PAID',
      amountPaid: 500_000,
    }));
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...old,
      status: PaymentStatus.SUCCESS,
    }));

    await expect(
      ctx.service.createPayment(
        { requestIds: [requestId], method: 'PAYOS' },
        studentId,
        UserRole.Student,
        '127.0.0.1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.paymentRequestsService.markAsPaid).toHaveBeenCalledTimes(1);
    expect(ctx.payosGateway.cancelPaymentLink).not.toHaveBeenCalled();
  });

  it('cancels an unpaid open payment on the same request before creating a new one', async () => {
    const studentId = new Types.ObjectId().toString();
    const requestId = new Types.ObjectId().toString();
    const old = makePayment({ amount: 500_000 });

    ctx.paymentRequestsService.validateRequestsForPayment.mockImplementation(
      async () => ({ requests: [{}], totalAmount: 500_000 }),
    );
    ctx.paymentModel.find.mockImplementationOnce(() => query([old]));
    ctx.payosGateway.getPaymentLink.mockImplementation(async () => ({
      status: 'PENDING',
      amountPaid: 0,
    }));
    ctx.paymentModel.updateOne.mockImplementation(async () => ({
      modifiedCount: 1,
    }));
    // Dừng sau bước supersede để không phải mock toàn bộ luồng tạo mới
    ctx.userModel.findById.mockReturnValue({ lean: jest.fn(async () => null) });

    await expect(
      ctx.service.createPayment(
        { requestIds: [requestId], method: 'PAYOS' },
        studentId,
        UserRole.Student,
        '127.0.0.1',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(ctx.payosGateway.cancelPaymentLink).toHaveBeenCalledWith(
      1766000000000123,
      expect.any(String),
    );
    const [filter, update] = ctx.paymentModel.updateOne.mock.calls[0];
    expect(filter.status.$in).toContain(PaymentStatus.PENDING);
    expect(update.$set.status).toBe(PaymentStatus.CANCELLED);
  });
});

// ============================================================
describe('PaymentsService.handlePayosWebhook (SEC-01)', () => {
  let ctx: ReturnType<typeof buildService>;
  const orderCode = 1766000000000123;

  beforeEach(() => {
    ctx = buildService();
  });

  function webhookBody(overrides: Record<string, unknown> = {}): any {
    return {
      code: '00',
      desc: 'success',
      success: true,
      signature: 'sig',
      data: {
        orderCode,
        amount: 1_500_000,
        code: '00',
        reference: 'FT123',
        transactionDateTime: '2026-12-22 10:00:00',
      },
      ...overrides,
    };
  }

  it('rejects a webhook with an invalid signature and changes nothing', async () => {
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => {
      throw new Error('Data not integrity');
    });

    await expect(
      ctx.service.handlePayosWebhook(webhookBody()),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(ctx.paymentModel.findOne).not.toHaveBeenCalled();
    expect(ctx.paymentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('does not mark paid when the amount does not match', async () => {
    const body = webhookBody();
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => ({
      ...body.data,
      amount: 1_000,
    }));
    ctx.paymentModel.findOne.mockImplementation(async () => makePayment());

    const result = await ctx.service.handlePayosWebhook(body);

    expect(result.success).toBe(false);
    expect(ctx.paymentModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(ctx.paymentRequestsService.markAsPaid).not.toHaveBeenCalled();
  });

  it('ignores a non-success webhook code', async () => {
    const body = webhookBody({ code: '01' });
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => body.data);
    ctx.paymentModel.findOne.mockImplementation(async () => makePayment());

    await ctx.service.handlePayosWebhook(body);

    expect(ctx.paymentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('marks paid with a conditional update when signature and amount are valid', async () => {
    const body = webhookBody();
    const payment = makePayment();
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => body.data);
    ctx.paymentModel.findOne.mockImplementation(async () => payment);
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.SUCCESS,
    }));

    const result = await ctx.service.handlePayosWebhook(body);

    expect(result).toEqual({ success: true, message: 'Payment confirmed' });
    const [filter, update] = ctx.paymentModel.findOneAndUpdate.mock.calls[0];
    expect(filter._id).toBe(payment._id);
    expect(filter.status.$in).not.toContain(PaymentStatus.SUCCESS);
    expect(update.$set.status).toBe(PaymentStatus.SUCCESS);
    expect(update.$set.vnpTransactionNo).toBe('FT123');
    expect(ctx.paymentRequestsService.markAsPaid).toHaveBeenCalledTimes(1);
    expect(ctx.emitMock).toHaveBeenCalled();
  });

  it('is idempotent: a replayed webhook for a SUCCESS payment has no side effects', async () => {
    const body = webhookBody();
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => body.data);
    ctx.paymentModel.findOne.mockImplementation(async () =>
      makePayment({ status: PaymentStatus.SUCCESS }),
    );

    const result = await ctx.service.handlePayosWebhook(body);

    expect(result.message).toBe('Already processed');
    expect(ctx.paymentModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(ctx.emitMock).not.toHaveBeenCalled();
    expect(ctx.transactionModel).not.toHaveBeenCalled();
  });

  it('is race-safe: losing the conditional update emits nothing', async () => {
    const body = webhookBody();
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => body.data);
    ctx.paymentModel.findOne.mockImplementation(async () => makePayment());
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => null);

    const result = await ctx.service.handlePayosWebhook(body);

    expect(result.message).toBe('Already processed');
    expect(ctx.paymentRequestsService.markAsPaid).not.toHaveBeenCalled();
    expect(ctx.emitMock).not.toHaveBeenCalled();
  });

  it('returns 200-style success for unknown orderCode (PayOS URL confirmation)', async () => {
    const body = webhookBody();
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => body.data);
    ctx.paymentModel.findOne.mockImplementation(async () => null);

    const result = await ctx.service.handlePayosWebhook(body);

    expect(result.success).toBe(true);
    expect(ctx.paymentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

// ============================================================
describe('PaymentsService reconciliation (trả trùng / link cũ)', () => {
  let ctx: ReturnType<typeof buildService>;
  const orderCode = 1766000000000123;
  beforeEach(() => {
    ctx = buildService();
  });

  function signedData(amount: number) {
    return {
      orderCode,
      amount,
      code: '00',
      reference: 'FT999',
      transactionDateTime: '2026-12-22 10:00:00',
    };
  }

  it('does NOT ignore money received for a payment already cancelled in our system: records it and flags for admin', async () => {
    const payment = makePayment({ status: PaymentStatus.CANCELLED });
    const data = signedData(payment.amount);
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => data);
    ctx.paymentModel.findOne.mockImplementation(async () => payment);
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.SUCCESS,
    }));

    const result = await ctx.service.handlePayosWebhook({
      code: '00',
      data,
    } as any);

    expect(result.message).toBe('Payment confirmed');
    const [filter, update] = ctx.paymentModel.findOneAndUpdate.mock.calls[0];
    expect(filter.status.$in).toContain(PaymentStatus.CANCELLED);
    expect(update.$set.status).toBe(PaymentStatus.SUCCESS);
    expect(update.$set.needsReconciliation).toBe(true);
    expect(update.$set.reconciliationNote).toContain('cancelled');
  });

  it('when a request was already paid by an earlier payment, the later one is flagged and does not overwrite the request', async () => {
    const earlierId = new Types.ObjectId('000000000000000000000001');
    const payment = makePayment({
      _id: new Types.ObjectId('000000000000000000000009'),
    });
    const data = signedData(payment.amount);
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => data);
    ctx.paymentModel.findOne.mockImplementation(async () => payment);
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.SUCCESS,
    }));
    ctx.paymentModel.find.mockImplementationOnce(() =>
      query([{ _id: earlierId }, { _id: payment._id }]),
    );

    await ctx.service.handlePayosWebhook({ code: '00', data } as any);

    expect(ctx.paymentRequestsService.markAsPaid).not.toHaveBeenCalled();
    const [flagFilter, flagUpdate] = ctx.paymentModel.updateMany.mock.calls[0];
    expect(flagFilter._id.$in.map(String)).toEqual([payment._id.toString()]);
    expect(flagUpdate.$set.needsReconciliation).toBe(true);
    expect(flagUpdate.$set.reconciliationNote).toContain(earlierId.toString());
  });

  it('the earliest payment stays primary and keeps the request link', async () => {
    const payment = makePayment({
      _id: new Types.ObjectId('000000000000000000000001'),
    });
    const laterId = new Types.ObjectId('000000000000000000000009');
    const data = signedData(payment.amount);
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => data);
    ctx.paymentModel.findOne.mockImplementation(async () => payment);
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.SUCCESS,
    }));
    ctx.paymentModel.find.mockImplementationOnce(() =>
      query([{ _id: payment._id }, { _id: laterId }]),
    );

    await ctx.service.handlePayosWebhook({ code: '00', data } as any);

    expect(ctx.paymentRequestsService.markAsPaid).toHaveBeenCalledWith(
      payment.requestIds.map(String),
      payment._id,
      { receivedAmount: payment.amount },
    );
    const [flagFilter] = ctx.paymentModel.updateMany.mock.calls[0];
    expect(flagFilter._id.$in.map(String)).toEqual([laterId.toString()]);
  });

  it('a replayed webhook for a flagged duplicate never re-links the request', async () => {
    const data = signedData(1_500_000);
    ctx.payosGateway.verifyWebhook.mockImplementation(async () => data);
    ctx.paymentModel.findOne.mockImplementation(async () =>
      makePayment({ status: PaymentStatus.SUCCESS, needsReconciliation: true }),
    );

    await ctx.service.handlePayosWebhook({ code: '00', data } as any);

    expect(ctx.paymentRequestsService.markAsPaid).not.toHaveBeenCalled();
  });

  it('admin resolve clears the flag only for flagged payments', async () => {
    ctx.paymentModel.findOne.mockImplementation(async () =>
      makePayment({
        reconciliationOutcome: 'refunded',
        refundedAmount: makePayment().amount,
      }),
    );
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => null);
    await expect(
      ctx.service.resolveReconciliation(
        new Types.ObjectId().toString(),
        new Types.ObjectId().toString(),
        { note: 'Đã hoàn tiền', outcome: 'refunded' },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    const [filter] = ctx.paymentModel.findOneAndUpdate.mock.calls[0];
    expect(filter.needsReconciliation).toBe(true);
  });
});

// ============================================================
describe('PaymentsService.handlePayosReturn (SEC-01)', () => {
  let ctx: ReturnType<typeof buildService>;
  beforeEach(() => {
    ctx = buildService();
  });

  it('does NOT trust status=PAID / code=00 from the query string', async () => {
    ctx.paymentModel.findOne.mockImplementation(async () => makePayment());
    ctx.payosGateway.getPaymentLink.mockImplementation(async () => ({
      status: 'PENDING',
      amountPaid: 0,
    }));

    const result = await ctx.service.handlePayosReturn({
      orderCode: '1766000000000123',
      status: 'PAID',
      code: '00',
    });

    expect(result.success).toBe(false);
    expect(ctx.paymentModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(ctx.paymentRequestsService.markAsPaid).not.toHaveBeenCalled();
  });

  it('does not call PayOS for payments older than 24h (G4b-V2)', async () => {
    ctx.paymentModel.findOne.mockImplementation(async () =>
      makePayment({ createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) }),
    );

    const result = await ctx.service.handlePayosReturn({
      orderCode: '1766000000000123',
    });

    expect(result.success).toBe(false);
    expect(ctx.payosGateway.getPaymentLink).not.toHaveBeenCalled();
    expect(ctx.paymentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('does NOT trust cancel=true from the query string', async () => {
    ctx.paymentModel.findOne.mockImplementation(async () => makePayment());
    ctx.payosGateway.getPaymentLink.mockImplementation(async () => ({
      status: 'PENDING',
      amountPaid: 0,
    }));

    await ctx.service.handlePayosReturn({
      orderCode: '1766000000000123',
      cancel: 'true',
    });

    expect(ctx.paymentModel.updateOne).not.toHaveBeenCalled();
  });

  it('marks paid only when PayOS itself reports PAID for the full amount', async () => {
    const payment = makePayment();
    ctx.paymentModel.findOne.mockImplementation(async () => payment);
    ctx.payosGateway.getPaymentLink.mockImplementation(async () => ({
      status: 'PAID',
      amountPaid: payment.amount,
    }));
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.SUCCESS,
    }));

    const result = await ctx.service.handlePayosReturn({
      orderCode: '1766000000000123',
    });

    expect(result.success).toBe(true);
    expect(ctx.payosGateway.getPaymentLink).toHaveBeenCalledWith(
      1766000000000123,
    );
    expect(ctx.paymentRequestsService.markAsPaid).toHaveBeenCalledTimes(1);
  });

  it('never downgrades a SUCCESS payment when user returns with cancel', async () => {
    ctx.paymentModel.findOne.mockImplementation(async () =>
      makePayment({ status: PaymentStatus.SUCCESS }),
    );

    const result = await ctx.service.handlePayosReturn({
      orderCode: '1766000000000123',
      cancel: 'true',
    });

    expect(result.success).toBe(true);
    expect(ctx.paymentModel.updateOne).not.toHaveBeenCalled();
    expect(ctx.payosGateway.getPaymentLink).not.toHaveBeenCalled();
  });

  it('rejects a malformed orderCode without touching the database', async () => {
    const result = await ctx.service.handlePayosReturn({
      orderCode: '{"$gt":""}',
    });
    expect(result.success).toBe(false);
    expect(ctx.paymentModel.findOne).not.toHaveBeenCalled();
  });

  it('redirect platform follows the stored payment, not the query', async () => {
    ctx.paymentModel.findOne.mockImplementation(async () =>
      makePayment({ status: PaymentStatus.SUCCESS, returnPlatform: 'mobile' }),
    );
    const result = await ctx.service.handlePayosReturn({
      orderCode: '1766000000000123',
      platform: 'web',
    });
    expect(result.platform).toBe('mobile');
  });
});

// ============================================================
describe('PaymentsService.handleFakePayosCallback (SEC-01)', () => {
  let ctx: ReturnType<typeof buildService>;
  beforeEach(() => {
    ctx = buildService();
  });

  it('is disabled (404) unless ENABLE_FAKE_PAYMENT=true outside production', async () => {
    delete process.env.ENABLE_FAKE_PAYMENT;
    const payment = makePayment({ method: PaymentMethod.FAKE });

    await expect(
      ctx.service.handleFakePayosCallback(payment._id.toString(), 'SUCCESS', {
        _id: payment.paidBy,
        role: UserRole.Student,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.paymentModel.findById).not.toHaveBeenCalled();
  });

  it('only the payer can complete a fake payment', async () => {
    process.env.ENABLE_FAKE_PAYMENT = 'true';
    process.env.NODE_ENV = 'test';
    const payment = makePayment({ method: PaymentMethod.FAKE });
    ctx.paymentModel.findById.mockImplementation(async () => payment);

    await expect(
      ctx.service.handleFakePayosCallback(payment._id.toString(), 'SUCCESS', {
        _id: new Types.ObjectId(),
        role: UserRole.Student,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.paymentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('emits realtime update for student and payer after successful dev callback', async () => {
    process.env.ENABLE_FAKE_PAYMENT = 'true';
    process.env.NODE_ENV = 'test';
    const payment = makePayment({ method: PaymentMethod.FAKE });
    ctx.paymentModel.findById.mockImplementation(async () => payment);
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.SUCCESS,
    }));

    const result = await ctx.service.handleFakePayosCallback(
      payment._id.toString(),
      'SUCCESS',
      { _id: payment.paidBy, role: UserRole.Parent },
    );

    expect(result.success).toBe(true);
    expect(ctx.toMock).toHaveBeenCalledWith(`user_${payment.studentId}`);
    expect(ctx.toMock).toHaveBeenCalledWith(`user_${payment.paidBy}`);
    expect(ctx.emitMock).toHaveBeenCalledWith(
      'paymentStatusUpdated',
      expect.objectContaining({ status: PaymentStatus.SUCCESS }),
    );
  });
});

// ============================================================
describe('PaymentsService.findById ownership (SEC-01 IDOR)', () => {
  let ctx: ReturnType<typeof buildService>;
  beforeEach(() => {
    ctx = buildService();
  });

  function mockFindById(payment: any) {
    ctx.paymentModel.findById.mockReturnValue({
      populate: jest.fn().mockReturnThis(),
      exec: jest.fn(async () => payment),
    });
  }

  it('hides another student payment behind 404', async () => {
    const payment = makePayment();
    mockFindById(payment);

    await expect(
      ctx.service.findById(payment._id.toString(), {
        _id: new Types.ObjectId(),
        role: UserRole.Student,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('hides payments from teachers', async () => {
    const payment = makePayment();
    mockFindById(payment);

    await expect(
      ctx.service.findById(payment._id.toString(), {
        _id: new Types.ObjectId(),
        role: UserRole.Teacher,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('allows the student owner (populated refs)', async () => {
    const payment = makePayment();
    const populated = {
      ...payment,
      studentId: { _id: payment.studentId, name: 'HS' },
      paidBy: { _id: payment.paidBy, name: 'PH' },
    };
    mockFindById(populated);

    await expect(
      ctx.service.findById(payment._id.toString(), {
        _id: payment.studentId,
        role: UserRole.Student,
      }),
    ).resolves.toBe(populated);
  });

  it('allows the parent of the student', async () => {
    const payment = makePayment();
    mockFindById(payment);
    mockParentChildren(ctx.userModel, [payment.studentId.toString()]);

    await expect(
      ctx.service.findById(payment._id.toString(), {
        _id: new Types.ObjectId(),
        role: UserRole.Parent,
      }),
    ).resolves.toBe(payment);
  });

  it('allows admin', async () => {
    const payment = makePayment();
    mockFindById(payment);

    await expect(
      ctx.service.findById(payment._id.toString(), {
        _id: new Types.ObjectId(),
        role: UserRole.Admin,
      }),
    ).resolves.toBe(payment);
  });
});

// ============================================================
describe('PaymentsService.confirmCashPayment (race)', () => {
  it('does not mark requests paid twice when two admins confirm at once', async () => {
    const ctx = buildService();
    const payment = makePayment({
      method: PaymentMethod.CASH,
      status: PaymentStatus.PENDING_CASH,
    });
    ctx.paymentModel.findById.mockImplementation(async () => payment);
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => null);

    const result = await ctx.service.confirmCashPayment(
      { paymentId: payment._id.toString() },
      new Types.ObjectId().toString(),
    );

    expect(result.success).toBe(true);
    expect(ctx.paymentRequestsService.markAsPaid).not.toHaveBeenCalled();
  });
});

// ============================================================
describe('PaymentsService: tiền mặt đang chờ (PENDING_CASH)', () => {
  let ctx: ReturnType<typeof buildService>;
  beforeEach(() => {
    ctx = buildService();
    ctx.paymentRequestsService.validateRequestsForPayment.mockImplementation(
      async () => ({ requests: [{}], totalAmount: 500_000 }),
    );
  });

  it.each(['PAYOS', 'CASH'] as const)(
    'blocks creating a new %s payment while a cash payment is awaiting confirmation, and never cancels it',
    async (method) => {
      const pendingCash = makePayment({
        method: PaymentMethod.CASH,
        status: PaymentStatus.PENDING_CASH,
        vnpTxnRef: undefined,
      });
      ctx.paymentModel.find.mockImplementationOnce(() => query([pendingCash]));

      await expect(
        ctx.service.createPayment(
          { requestIds: [new Types.ObjectId().toString()], method },
          new Types.ObjectId().toString(),
          UserRole.Student,
          '127.0.0.1',
        ),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(ctx.paymentModel.updateOne).not.toHaveBeenCalled();
      expect(ctx.paymentModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(ctx.payosGateway.cancelPaymentLink).not.toHaveBeenCalled();
      expect(ctx.saveMock).not.toHaveBeenCalled();
    },
  );

  it('admin cancel only touches a CASH payment that is still PENDING_CASH', async () => {
    const payment = makePayment({
      method: PaymentMethod.CASH,
      status: PaymentStatus.PENDING_CASH,
    });
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.CANCELLED,
    }));
    const adminId = new Types.ObjectId().toString();

    const result = await ctx.service.cancelCashPayment(
      payment._id.toString(),
      adminId,
      'Phụ huynh chuyển sang trả online',
    );

    expect(result.success).toBe(true);
    const [filter, update] = ctx.paymentModel.findOneAndUpdate.mock.calls[0];
    expect(filter.method).toBe(PaymentMethod.CASH);
    expect(filter.status).toBe(PaymentStatus.PENDING_CASH);
    expect(update.$set.status).toBe(PaymentStatus.CANCELLED);
    expect(ctx.transactionModel).toHaveBeenCalledWith(
      expect.objectContaining({
        performedBy: new Types.ObjectId(adminId),
      }),
    );
  });

  it('admin cancel refuses (409) a cash payment that was already confirmed', async () => {
    const payment = makePayment({
      method: PaymentMethod.CASH,
      status: PaymentStatus.SUCCESS,
    });
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => null);
    ctx.paymentModel.findById.mockImplementation(async () => payment);

    await expect(
      ctx.service.cancelCashPayment(
        payment._id.toString(),
        new Types.ObjectId().toString(),
        'nhầm',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

// ============================================================
describe('PaymentsService: thông báo tự động (BE-17)', () => {
  let ctx: ReturnType<typeof buildService>;
  beforeEach(() => {
    ctx = buildService();
  });

  const recipientsOf = (key: string) =>
    ctx.notifications.createOnce.mock.calls
      .filter(([, k]: any[]) => k === key)
      .map(([dto]: any[]) => dto.userId)
      .sort();

  it('admin xác nhận tiền mặt: báo người trả, học sinh và phụ huynh, dedupe theo paymentId', async () => {
    const parentId = new Types.ObjectId();
    const payment = makePayment({
      method: PaymentMethod.CASH,
      status: PaymentStatus.PENDING_CASH,
      subjectName: 'Toán 9',
    });
    ctx.paymentModel.findById.mockImplementation(async () => payment);
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.SUCCESS,
    }));
    ctx.userModel.findById.mockReturnValue(
      query({ name: 'Nguyễn Văn A', email: 'hs@example.com' }),
    );
    ctx.userModel.find.mockImplementation(() => query([{ _id: parentId }]));

    await ctx.service.confirmCashPayment(
      { paymentId: payment._id.toString() },
      new Types.ObjectId().toString(),
    );

    const key = `payment:success:${payment._id.toString()}`;
    expect(recipientsOf(key)).toEqual(
      [payment.paidBy, payment.studentId, parentId].map(String).sort(),
    );
    const [dto] = ctx.notifications.createOnce.mock.calls[0] as any[];
    expect(dto).toMatchObject({
      title: 'Thanh toán thành công',
      type: 'success',
      studentId: payment.studentId.toString(),
    });
    expect(dto.body).toContain('1.500.000đ');
    expect(dto.body).toContain('tiền mặt');
    expect(dto.body).toContain('Toán 9');
    // Tra phụ huynh theo cả childrenIds và childEmail của học sinh
    const [filter] = ctx.userModel.find.mock.calls[0] as any[];
    expect(filter.role).toBe(UserRole.Parent);
    expect(filter.$or).toHaveLength(2);
  });

  it('người trả cũng là học sinh: chỉ 1 thông báo cho người đó', async () => {
    const studentId = new Types.ObjectId();
    const payment = makePayment({
      method: PaymentMethod.CASH,
      status: PaymentStatus.PENDING_CASH,
      paidBy: studentId,
      studentId,
    });
    ctx.paymentModel.findById.mockImplementation(async () => payment);
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.SUCCESS,
    }));
    ctx.userModel.findById.mockReturnValue(query(null));

    await ctx.service.confirmCashPayment(
      { paymentId: payment._id.toString() },
      new Types.ObjectId().toString(),
    );

    expect(ctx.notifications.createOnce).toHaveBeenCalledTimes(1);
  });

  it('webhook gửi lại lần 2 (đã SUCCESS) không tạo thêm thông báo', async () => {
    const payment = makePayment({
      method: PaymentMethod.CASH,
      status: PaymentStatus.PENDING_CASH,
    });
    ctx.paymentModel.findById.mockImplementation(async () => payment);
    // Lời gọi trùng: cập nhật có điều kiện không khớp
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => null);

    await ctx.service.confirmCashPayment(
      { paymentId: payment._id.toString() },
      new Types.ObjectId().toString(),
    );

    expect(ctx.notifications.createOnce).not.toHaveBeenCalled();
  });

  it('lỗi tạo thông báo không làm hỏng việc xác nhận thanh toán', async () => {
    const payment = makePayment({
      method: PaymentMethod.CASH,
      status: PaymentStatus.PENDING_CASH,
    });
    ctx.paymentModel.findById.mockImplementation(async () => payment);
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.SUCCESS,
    }));
    ctx.userModel.findById.mockReturnValue(query(null));
    ctx.notifications.createOnce.mockImplementation(async () => {
      throw new Error('db down');
    });

    const result = await ctx.service.confirmCashPayment(
      { paymentId: payment._id.toString() },
      new Types.ObjectId().toString(),
    );

    expect(result.success).toBe(true);
    expect(ctx.paymentRequestsService.markAsPaid).toHaveBeenCalled();
  });

  it('admin huỷ yêu cầu tiền mặt: báo người tạo yêu cầu và học sinh kèm lý do', async () => {
    const payment = makePayment({
      method: PaymentMethod.CASH,
      status: PaymentStatus.PENDING_CASH,
      amount: 2_000_000,
    });
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => ({
      ...payment,
      status: PaymentStatus.CANCELLED,
    }));

    await ctx.service.cancelCashPayment(
      payment._id.toString(),
      new Types.ObjectId().toString(),
      'Phụ huynh chuyển sang trả online',
    );

    const key = `payment:cash-cancelled:${payment._id.toString()}`;
    expect(recipientsOf(key)).toEqual(
      [payment.paidBy, payment.studentId].map(String).sort(),
    );
    const [dto] = ctx.notifications.createOnce.mock.calls[0] as any[];
    expect(dto.body).toBe(
      'Yêu cầu nộp tiền mặt 2.000.000đ đã được trung tâm huỷ. Lý do: Phụ huynh chuyển sang trả online. Bạn có thể thanh toán lại.',
    );
    expect(dto.studentId).toBe(payment.studentId.toString());
  });

  it('huỷ thất bại (409) thì không gửi thông báo', async () => {
    const payment = makePayment({
      method: PaymentMethod.CASH,
      status: PaymentStatus.SUCCESS,
    });
    ctx.paymentModel.findOneAndUpdate.mockImplementation(async () => null);
    ctx.paymentModel.findById.mockImplementation(async () => payment);

    await expect(
      ctx.service.cancelCashPayment(payment._id.toString(), new Types.ObjectId().toString(), 'x'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(ctx.notifications.createOnce).not.toHaveBeenCalled();
  });
});

// ============================================================
describe('PaymentsService: giữ chỗ mã đơn PayOS (E11000 retry)', () => {
  let ctx: ReturnType<typeof buildService>;
  const studentId = new Types.ObjectId().toString();
  const duplicateKeyError = Object.assign(
    new Error('E11000 duplicate key error index: vnpTxnRef_1'),
    { code: 11000, keyPattern: { vnpTxnRef: 1 } },
  );

  beforeEach(() => {
    ctx = buildService();
    ctx.paymentRequestsService.validateRequestsForPayment.mockImplementation(
      async () => ({
        requests: [{ classSubject: 'Toán' }],
        totalAmount: 500_000,
      }),
    );
    ctx.userModel.findById.mockReturnValue({
      lean: jest.fn(async () => ({ _id: studentId })),
    });
    ctx.payosGateway.createPayment = jest.fn(async (params: any) => ({
      paymentUrl: 'https://pay.test/checkout',
      vnpTxnRef: `PAYOS_${params.orderCode}`,
    }));
    ctx.gatewayFactory.getByMethod.mockReturnValue(ctx.payosGateway);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function create() {
    return ctx.service.createPayment(
      { requestIds: [new Types.ObjectId().toString()], method: 'PAYOS' },
      studentId,
      UserRole.Student,
      '127.0.0.1',
    );
  }

  it('retries with a new orderCode when the first one collides, and PayOS receives the reserved code', async () => {
    jest
      .spyOn(PayosGateway, 'generateOrderCode')
      .mockReturnValueOnce(111)
      .mockReturnValueOnce(222);
    const savedRefs: string[] = [];
    ctx.saveMock
      .mockImplementationOnce(async function (this: any) {
        savedRefs.push(this.vnpTxnRef);
        throw duplicateKeyError;
      })
      .mockImplementationOnce(async function (this: any) {
        savedRefs.push(this.vnpTxnRef);
        return this;
      });

    const result = await create();

    expect(savedRefs).toEqual(['PAYOS_111', 'PAYOS_222']);
    expect(ctx.payosGateway.createPayment).toHaveBeenCalledTimes(1);
    expect(ctx.payosGateway.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({ orderCode: 222 }),
    );
    expect(result.vnpTxnRef).toBe('PAYOS_222');
  });

  it('gives up after 3 collisions with 503 and never calls PayOS', async () => {
    ctx.saveMock.mockImplementation(async () => {
      throw duplicateKeyError;
    });

    await expect(create()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(ctx.saveMock).toHaveBeenCalledTimes(3);
    expect(ctx.payosGateway.createPayment).not.toHaveBeenCalled();
  });

  it('does not retry on other database errors', async () => {
    const otherError = Object.assign(new Error('E11000 on _id'), {
      code: 11000,
      keyPattern: { _id: 1 },
    });
    ctx.saveMock.mockImplementation(async () => {
      throw otherError;
    });

    await expect(create()).rejects.toBe(otherError);
    expect(ctx.saveMock).toHaveBeenCalledTimes(1);
  });

  it('marks the reserved payment FAILED when PayOS link creation fails', async () => {
    ctx.payosGateway.createPayment = jest.fn(async () => {
      throw new Error('ECONNRESET');
    });

    await expect(create()).rejects.toBeInstanceOf(ServiceUnavailableException);
    const [filter, update] = ctx.paymentModel.updateOne.mock.calls[0];
    expect(filter.status).toBe(PaymentStatus.PENDING);
    expect(update.$set.status).toBe(PaymentStatus.FAILED);
  });
});

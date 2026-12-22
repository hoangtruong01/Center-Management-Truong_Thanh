import { Injectable } from '@nestjs/common';
import { PaymentGateway } from './payment.gateway';
import { FakeGateway } from './fake.gateway';
import { PayosGateway } from './payos.gateway';
import { PaymentMethod } from '../schemas/payment.schema';

@Injectable()
export class PaymentGatewayFactory {
  // FakeGateway doesn't have dependencies so we can instantiate it directly or inject it
  private fakeGateway = new FakeGateway();

  constructor(private readonly payosGateway: PayosGateway) {}

  /**
   * Cổng giả (FAKE) chỉ dùng để thử nghiệm. Chỉ bật khi đặt rõ
   * ENABLE_FAKE_PAYMENT=true VÀ không chạy production.
   * Mặc định là TẮT, kể cả khi quên đặt NODE_ENV.
   */
  static isFakeEnabled(): boolean {
    return (
      process.env.ENABLE_FAKE_PAYMENT === 'true' &&
      process.env.NODE_ENV !== 'production'
    );
  }

  getByMethod(method: string): PaymentGateway | null {
    switch (method) {
      case PaymentMethod.FAKE:
        return PaymentGatewayFactory.isFakeEnabled() ? this.fakeGateway : null;
      case PaymentMethod.PAYOS:
        return this.payosGateway;
      // CASH không cần gateway, service tự xử lý
      default:
        return null;
    }
  }
}

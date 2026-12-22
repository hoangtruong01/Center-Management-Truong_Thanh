import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import {
  PaymentGateway,
  CreatePaymentParams,
  PaymentResult,
} from './payment.gateway';

import { PayOS } from '@payos/node';
import type {
  Webhook,
  WebhookData,
} from '@payos/node/lib/resources/webhooks/webhook';
import type { PaymentLink } from '@payos/node/lib/resources/v2/payment-requests/payment-requests';

export type { Webhook as PayosWebhook, WebhookData as PayosWebhookData };
export type { PaymentLink as PayosPaymentLink };

@Injectable()
export class PayosGateway implements PaymentGateway {
  private readonly logger = new Logger(PayosGateway.name);
  private payOS: PayOS | null;

  constructor() {
    const clientId = process.env.PAYOS_CLIENT_ID;
    const apiKey = process.env.PAYOS_API_KEY;
    const checksumKey = process.env.PAYOS_CHECKSUM_KEY;

    if (!clientId || !apiKey || !checksumKey) {
      this.payOS = null;
    } else {
      this.payOS = new PayOS({
        clientId,
        apiKey,
        checksumKey,
      });
    }
  }

  get isConfigured(): boolean {
    return this.payOS !== null;
  }

  private requireClient(): PayOS {
    if (!this.payOS) {
      throw new ServiceUnavailableException(
        'Cổng thanh toán PayOS chưa được cấu hình',
      );
    }
    return this.payOS;
  }

  /**
   * Mã đơn hàng PayOS phải là số nguyên dương và duy nhất.
   * Dùng mili-giây hiện tại nhân 1000 cộng số ngẫu nhiên để tránh trùng khi
   * nhiều người tạo thanh toán trong cùng một mili-giây
   * (vẫn nhỏ hơn Number.MAX_SAFE_INTEGER).
   */
  static generateOrderCode(): number {
    return Date.now() * 1000 + randomInt(0, 1000);
  }

  async createPayment(params: CreatePaymentParams): Promise<PaymentResult> {
    const payOS = this.requireClient();

    const orderCode = params.orderCode ?? PayosGateway.generateOrderCode();

    // Return URL phải trỏ về BACKEND để server tự hỏi PayOS trạng thái thật
    const backendUrl = process.env.BACKEND_URL || 'http://localhost:3000';
    const returnUrl = `${backendUrl}/payments/payos/return`;
    const cancelUrl = `${backendUrl}/payments/payos/return`;

    // PayOS yêu cầu description <= 25 ký tự
    let description = params.orderInfo || 'Thanh toan hoc phi';
    if (description.length > 25) {
      description = description.substring(0, 22) + '...';
    }

    const response = await payOS.paymentRequests.create({
      orderCode,
      amount: params.amount,
      description,
      returnUrl,
      cancelUrl,
    });

    if (!response || !response.checkoutUrl) {
      throw new ServiceUnavailableException(
        'PayOS không trả về link thanh toán hợp lệ',
      );
    }

    return {
      paymentUrl: response.checkoutUrl,
      vnpTxnRef: `PAYOS_${orderCode}`,
    };
  }

  /**
   * Kiểm chữ ký webhook bằng checksum key. Ném lỗi nếu dữ liệu bị sửa
   * hoặc không có chữ ký.
   */
  async verifyWebhook(body: Webhook): Promise<WebhookData> {
    const payOS = this.requireClient();
    return payOS.webhooks.verify(body);
  }

  /** Hỏi PayOS trạng thái thật của link thanh toán (gọi từ phía server). */
  async getPaymentLink(orderCode: number): Promise<PaymentLink> {
    const payOS = this.requireClient();
    return payOS.paymentRequests.get(orderCode);
  }

  /** Huỷ link thanh toán trên PayOS. Không ném lỗi, chỉ ghi log. */
  async cancelPaymentLink(orderCode: number, reason: string): Promise<void> {
    if (!this.payOS) return;
    try {
      await this.payOS.paymentRequests.cancel(orderCode, reason);
    } catch (error) {
      this.logger.warn(
        `Không huỷ được link PayOS ${orderCode}: ${(error as Error).message}`,
      );
    }
  }
}

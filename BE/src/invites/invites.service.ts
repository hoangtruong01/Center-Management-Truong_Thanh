import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as crypto from 'crypto';
import {
  InviteToken,
  InviteTokenDocument,
} from './schemas/invite-token.schema';
import { CreateInviteDto, INVITABLE_ROLES } from './dto/create-invite.dto';

/** Thời gian giữ chỗ token khi đăng ký; quá hạn (request treo/chết) thì người khác dùng lại được. */
export const INVITE_RESERVATION_MS = 2 * 60 * 1000;

@Injectable()
export class InvitesService {
  constructor(
    @InjectModel(InviteToken.name)
    private readonly inviteModel: Model<InviteTokenDocument>,
  ) {}

  private generateToken() {
    return crypto.randomBytes(24).toString('hex');
  }

  async create(dto: CreateInviteDto, adminId: string) {
    // DAT-01: chặn cả khi gọi không qua ValidationPipe.
    if (!(INVITABLE_ROLES as readonly string[]).includes(dto.role)) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'INVITE_ROLE_NOT_ALLOWED',
        message: 'Vai trò mời chỉ được là học sinh, phụ huynh hoặc giáo viên',
      });
    }
    const expiredAt = dto.expiredAt
      ? new Date(dto.expiredAt)
      : new Date(Date.now() + 1000 * 60 * 60 * 72); // default 72h
    const token = this.generateToken();
    const created = await this.inviteModel.create({
      token,
      role: dto.role,
      classId: dto.classId,
      branchId: dto.branchId,
      expiredAt,
      createdBy: adminId,
    });
    return {
      token: created.token,
      expiredAt: created.expiredAt,
      role: created.role,
      classId: created.classId,
      branchId: created.branchId,
    };
  }

  /**
   * DAT-01: giữ chỗ token nguyên tử. Chỉ một request giữ được token tại một thời điểm;
   * token đã dùng, hết hạn, sai hay đang được giữ đều trả cùng một lỗi 403 chung.
   */
  async reserveToken(token: string) {
    const now = new Date();
    const doc = await this.inviteModel
      .findOneAndUpdate(
        {
          token,
          role: { $in: INVITABLE_ROLES }, // lời mời admin tạo trước DAT-01 không dùng được
          usedAt: null,
          expiredAt: { $gt: now },
          $or: [
            { reservedAt: null },
            {
              reservedAt: {
                $lt: new Date(now.getTime() - INVITE_RESERVATION_MS),
              },
            },
          ],
        },
        { $set: { reservedAt: now } },
        { new: true },
      )
      .exec();
    if (!doc) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'INVITE_INVALID',
        message: 'Lời mời không hợp lệ hoặc đã hết hạn',
      });
    }
    return doc;
  }

  /** Tạo tài khoản xong: đánh dấu đã dùng (chỉ khi request này còn đang giữ). */
  async markUsed(id: string, reservedAt: Date) {
    await this.inviteModel
      .updateOne(
        { _id: id, reservedAt, usedAt: null },
        { $set: { usedAt: new Date() } },
      )
      .exec();
  }

  /** Tạo tài khoản lỗi: nhả token để dùng lại. */
  async release(id: string, reservedAt: Date) {
    await this.inviteModel
      .updateOne(
        { _id: id, reservedAt, usedAt: null },
        { $set: { reservedAt: null } },
      )
      .exec();
  }
}

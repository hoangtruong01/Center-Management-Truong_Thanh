import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from '../../users/schemas/user.schema';
import {
  ClassEntity,
  ClassSchema,
} from '../../classes/schemas/class.schema';
import { AccessPolicyService } from './access-policy.service';

/**
 * Bộ kiểm quyền dùng chung. @Global: AppModule import 1 lần, module nghiệp vụ chỉ cần
 * inject AccessPolicyService. Chỉ đăng ký schema User và Class, không import UsersModule
 * hay ClassesModule => không phụ thuộc vòng.
 */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: ClassEntity.name, schema: ClassSchema },
    ]),
  ],
  providers: [AccessPolicyService],
  exports: [AccessPolicyService],
})
export class AuthzModule {}

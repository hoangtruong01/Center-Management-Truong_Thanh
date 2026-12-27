import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ClassesService } from './classes.service';
import { ClassesController } from './classes.controller';
import { ClassEntity, ClassSchema } from './schemas/class.schema';
import { Session, SessionSchema } from '../sessions/schemas/session.schema';
import { User, UserSchema } from '../users/schemas/user.schema';
import { Branch, BranchSchema } from '../branches/schemas/branch.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ClassEntity.name, schema: ClassSchema },
      { name: Session.name, schema: SessionSchema },
      // Kiểm người được ghi danh là học sinh (G2-14)
      { name: User.name, schema: UserSchema },
      // Tìm lớp theo tên cơ sở (CLS-08)
      { name: Branch.name, schema: BranchSchema },
    ]),
  ],
  controllers: [ClassesController],
  providers: [ClassesService],
  exports: [ClassesService],
})
export class ClassesModule {}

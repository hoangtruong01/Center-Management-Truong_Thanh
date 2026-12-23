import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PushToken, PushTokenSchema } from './schemas/push-token.schema';
import { PushService } from './push.service';
import { PushController } from './push.controller';

@Module({
  imports: [MongooseModule.forFeature([{ name: PushToken.name, schema: PushTokenSchema }])],
  controllers: [PushController],
  providers: [PushService],
  exports: [PushService],
})
export class PushModule {}

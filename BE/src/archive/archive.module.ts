import { Module } from '@nestjs/common';
import {
  ClassArchiveController,
  SessionArchiveController,
  UserArchiveController,
} from './archive.controllers';
import { ArchiveService } from './archive.service';

/** Model lấy qua kết nối chung, nên không import module nghiệp vụ nào (tránh phụ thuộc vòng). */
@Module({
  controllers: [
    UserArchiveController,
    ClassArchiveController,
    SessionArchiveController,
  ],
  providers: [ArchiveService],
})
export class ArchiveModule {}

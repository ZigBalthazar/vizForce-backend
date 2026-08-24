import { Module } from '@nestjs/common';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';
import { ReadsModule } from '../reads/reads.module';

@Module({
  imports: [ReadsModule],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}

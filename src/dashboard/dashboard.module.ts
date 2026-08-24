import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { ReadsModule } from '../reads/reads.module';

@Module({
  imports: [ReadsModule],
  controllers: [DashboardController],
})
export class DashboardModule {}

import { Module } from '@nestjs/common';
import { ExportController } from './export.controller';
import { ExportService } from './export.service';
import { ReadsModule } from '../reads/reads.module';

@Module({
  imports: [ReadsModule],
  controllers: [ExportController],
  providers: [ExportService],
})
export class ExportModule {}

import { Module } from '@nestjs/common';
import { WebController } from './web.controller';
import { ReadsModule } from '../reads/reads.module';

@Module({
  imports: [ReadsModule],
  controllers: [WebController],
})
export class WebModule {}

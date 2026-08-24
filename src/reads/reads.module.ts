import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReadEntity } from './read.entity';
import { ReadsService } from './reads.service';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [TypeOrmModule.forFeature([ReadEntity]), StorageModule],
  providers: [ReadsService],
  exports: [ReadsService],
})
export class ReadsModule {}

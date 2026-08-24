import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceToken } from './device-token.entity';
import { DeviceTokenService } from './device-token.service';
import { DeviceAuthGuard } from './device-auth.guard';
import { AdminGuard } from '../common/guards/admin.guard';

@Module({
  imports: [TypeOrmModule.forFeature([DeviceToken])],
  providers: [DeviceTokenService, DeviceAuthGuard, AdminGuard],
  exports: [DeviceTokenService, DeviceAuthGuard, AdminGuard],
})
export class AuthModule {}

import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { DeviceTokenService } from './device-token.service';

/**
 * Authenticates the device to the sync endpoint via a Bearer VizForce device token (spec §3.4).
 * No per-technician auth in POC/MVP — technician_id is carried as data.
 */
@Injectable()
export class DeviceAuthGuard implements CanActivate {
  constructor(private readonly tokens: DeviceTokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const header: string | undefined = req.headers['authorization'];
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException('missing device token');
    }
    const device = await this.tokens.validate(header.slice('Bearer '.length).trim());
    if (!device) {
      throw new UnauthorizedException('invalid or revoked device token');
    }
    req.device = device;
    return true;
  }
}

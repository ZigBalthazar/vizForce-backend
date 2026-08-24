import {
  CanActivate,
  ExecutionContext,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';

const INSECURE_DEFAULT_KEY = 'dev-admin-key';

/**
 * Minimal admin guard for dashboard + CSV export (spec §7, §8).
 * POC placeholder: header `x-api-key` compared to ADMIN_API_KEY.
 * Spec §9 flags real access control (JWT/SSO) as an open security action.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.get<string>('auth.adminApiKey');
    // Refuse to authenticate against the documented dev default — a guard wired
    // up without also setting ADMIN_API_KEY must fail closed, not open.
    if (!expected || expected === INSECURE_DEFAULT_KEY) {
      throw new InternalServerErrorException('ADMIN_API_KEY is not configured');
    }

    const req = context.switchToHttp().getRequest();
    const provided: unknown = req.headers['x-api-key'];
    if (typeof provided !== 'string' || !safeEqual(provided, expected)) {
      throw new UnauthorizedException('invalid or missing admin api key');
    }
    return true;
  }
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  // timingSafeEqual requires equal-length buffers; a length mismatch is itself
  // safe to short-circuit on since it leaks no more than "no match".
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

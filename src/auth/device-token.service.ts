import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { createHash, randomBytes } from 'crypto';
import { DeviceToken } from './device-token.entity';

@Injectable()
export class DeviceTokenService {
  constructor(
    @InjectRepository(DeviceToken)
    private readonly repo: Repository<DeviceToken>,
  ) {}

  static hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /** Returns the active DeviceToken for a plaintext token, or null. */
  async validate(token: string): Promise<DeviceToken | null> {
    const token_hash = DeviceTokenService.hash(token);
    return this.repo.findOne({ where: { token_hash, revoked_at: IsNull() } });
  }

  /** Enrol a device: creates a token row and returns the one-time plaintext value. */
  async enrol(device_id: string, label?: string): Promise<{ token: string; record: DeviceToken }> {
    const token = randomBytes(32).toString('hex');
    const record = this.repo.create({
      token_hash: DeviceTokenService.hash(token),
      device_id,
      label: label ?? null,
      revoked_at: null,
    });
    await this.repo.save(record);
    return { token, record };
  }

  async revoke(id: string): Promise<void> {
    await this.repo.update({ id }, { revoked_at: new Date() });
  }
}

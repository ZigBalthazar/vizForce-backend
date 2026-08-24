import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * VizForce device token issued at enrolment (spec §3.4).
 * The plaintext token is shown once at enrolment; only its SHA-256 hash is stored.
 */
@Entity('device_tokens')
export class DeviceToken {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index({ unique: true })
  @Column({ type: 'varchar' })
  token_hash!: string;

  @Column({ type: 'varchar' })
  device_id!: string;

  @Column({ type: 'varchar', nullable: true })
  label!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  enrolled_at!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  revoked_at!: Date | null;
}

import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CaptureStatus, HumanBypassReason, RejectionReason, SyncStatus, Verdict } from '../common/enums';

/**
 * One row per OCR event — the immutable audit + training + dashboard source of truth (spec §4).
 * record_id (app-generated UUID) is the primary/idempotency key (spec §3.5).
 * @ApiProperty decorators here describe the dashboard/export response shape —
 * they don't affect persistence, which is driven entirely by the @Column decorators.
 */
@Entity('reads')
export class ReadEntity {
  // --- identity ---
  @ApiProperty({ format: 'uuid' })
  @PrimaryColumn({ type: 'uuid' })
  record_id!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @Index()
  @Column({ type: 'uuid', nullable: true })
  task_id!: string | null; // from WFM, NOT unique per read

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'varchar', nullable: true })
  task_type!: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Index()
  @Column({ type: 'varchar', nullable: true })
  account_id!: string | null; // spec spells 'acccount_id' — standardised here (§10)

  // --- capture session (§4.3) ---
  // Groups every photo the technician took for one meter: the attempts they discarded
  // via retake plus the one they submitted. Not unique — one row per attempt shares it.
  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'Groups all capture attempts for one meter (retaken photos + the submitted one). ' +
      'Null on rows ingested before the app sent capture fields.',
  })
  @Index()
  @Column({ type: 'uuid', nullable: true })
  capture_session_id!: string | null;

  @ApiProperty({ description: '1-based position of this photo within its capture session', example: 4 })
  @Column({ type: 'integer', default: 1 })
  capture_attempt!: number;

  @ApiProperty({
    enum: CaptureStatus,
    description:
      'FINAL = the attempt the technician submitted; RETAKEN = one they went back and re-shot; ' +
      'ABANDONED = captured but never resolved (app closed mid-session)',
  })
  @Index()
  @Column({ type: 'enum', enum: CaptureStatus, default: CaptureStatus.FINAL })
  capture_status!: CaptureStatus;

  // App-defined open string id, same posture as rejection_reasons — the app's list of
  // why-was-this-discarded cases may grow, so unknown ids are stored/displayed as-is.
  @ApiPropertyOptional({
    nullable: true,
    example: 'low_confidence',
    description:
      'Why this attempt never became the submitted read — app-defined open id (e.g. ' +
      'processing_error, unsupported_meter, low_confidence, user_choice, app_closed). ' +
      'Null on FINAL rows.',
  })
  @Column({ type: 'varchar', nullable: true })
  discard_reason!: string | null;

  // --- location (accuracy TBD, §10.1) ---
  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'double precision', nullable: true })
  gis_x!: number | null;

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'double precision', nullable: true })
  gis_y!: number | null;

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'double precision', nullable: true })
  gis_accuracy!: number | null;

  // --- raw AI values (IMMUTABLE after capture, §4.2) ---
  @ApiPropertyOptional({ nullable: true, description: 'Immutable once stored' })
  @Column({ type: 'varchar', nullable: true })
  ai_serial_number!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Immutable once stored' })
  @Column({ type: 'varchar', nullable: true })
  ai_brandname!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Immutable once stored' })
  @Column({ type: 'varchar', nullable: true })
  ai_read_m3!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Immutable once stored' })
  @Column({ type: 'varchar', nullable: true })
  ai_read_litres!: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'double precision', nullable: true })
  confidence_m3!: number | null;

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'double precision', nullable: true })
  confidence_litres!: number | null;

  // The other two legs of the read. confidence_m3/litres above only ever describe the index,
  // so without these a low-confidence serial or a misidentified brand was invisible.
  @ApiPropertyOptional({
    nullable: true,
    example: 0.87,
    description: 'AI confidence for the serial number, 0-1 (character-level OCR confidence)',
  })
  @Column({ type: 'double precision', nullable: true })
  confidence_serial!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 0.92,
    description: 'AI confidence for the brand, 0-1 (meter-body detection confidence — the detection whose label is the brand)',
  })
  @Column({ type: 'double precision', nullable: true })
  confidence_brand!: number | null;

  // --- verdict ---
  @ApiProperty({ enum: Verdict })
  @Index()
  @Column({ type: 'enum', enum: Verdict })
  verdict!: Verdict;

  // @deprecated legacy single-value reason, pre-2026-08 app versions only.
  // No longer populated by ingestion — kept so historical rows stay readable/exportable.
  // See rejection_reasons below for the field the app now sends.
  @ApiPropertyOptional({ enum: RejectionReason, nullable: true, description: '@deprecated legacy single-value reason — superseded by rejection_reasons; only ever set on rows ingested before the app switched to the array field' })
  @Column({ type: 'enum', enum: RejectionReason, nullable: true })
  rejection_reason!: RejectionReason | null;

  // @deprecated legacy single-value reason, pre-2026-08 app versions only. See above.
  @ApiPropertyOptional({ enum: HumanBypassReason, nullable: true, description: '@deprecated legacy single-value reason — superseded by rejection_reasons; only ever set on rows ingested before the app switched to the array field' })
  @Column({ type: 'enum', enum: HumanBypassReason, nullable: true })
  human_bypass_reason!: HumanBypassReason | null;

  // Technician-selected reason id(s) for a REJECTED verdict or low-confidence override
  // (spec §4.1, updated). App-defined open string ids from either of the app's two
  // reason pickers (single-select "meter/photo undetectable", or multi-select
  // "report an issue" — hence an array, length 1+). Not a fixed enum: unrecognized
  // ids are stored/displayed as-is since the app's reason list may grow over time.
  @ApiPropertyOptional({
    type: [String],
    nullable: true,
    example: ['serial_painted', 'meter_painted'],
    description: 'App-defined reason ids for REJECTED/overridden records (open set, not a fixed enum). Absent/null for ACCEPTED or clean REVIEW records.',
  })
  @Column({ type: 'text', array: true, nullable: true })
  rejection_reasons!: string[] | null;

  // --- human corrections ---
  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'varchar', nullable: true })
  human_correction_read!: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'varchar', nullable: true })
  human_correction_sn!: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'varchar', nullable: true })
  human_correction_brand!: string | null;

  // --- derived final values (§4.2) ---
  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'varchar', nullable: true })
  final_correction_read!: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'varchar', nullable: true })
  final_correction_sn!: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'varchar', nullable: true })
  final_correction_brand!: string | null;

  // true when device-sent final_* disagreed with backend re-derivation (audit flag)
  @ApiProperty({ description: 'True when device-sent final_* disagreed with backend re-derivation' })
  @Column({ type: 'boolean', default: false })
  final_mismatch!: boolean;

  // --- images (§6) ---
  @ApiProperty({ description: 'Device-relative path — also the storage key' })
  @Column({ type: 'varchar' })
  image_path_raw!: string; // device-relative path (also the storage key)

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'varchar', nullable: true })
  image_path_ann!: string | null;

  // --- provenance / sync ---
  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  @Column({ type: 'timestamptz', nullable: true })
  captured_at!: Date | null;

  @ApiPropertyOptional({ nullable: true })
  @Index()
  @Column({ type: 'varchar', nullable: true })
  technician_id!: string | null;

  @ApiProperty()
  @Index()
  @Column({ type: 'varchar' })
  device_id!: string;

  @ApiProperty({ enum: SyncStatus })
  @Column({ type: 'enum', enum: SyncStatus, default: SyncStatus.SYNCED })
  sync_status!: SyncStatus;

  @ApiPropertyOptional({ format: 'date-time', nullable: true, description: 'Server-side successful-sync timestamp' })
  @Column({ type: 'timestamptz', nullable: true })
  sync_at!: Date | null; // server-side successful-sync timestamp

  @ApiProperty({ format: 'date-time' })
  @CreateDateColumn({ type: 'timestamptz' })
  ingested_at!: Date;
}

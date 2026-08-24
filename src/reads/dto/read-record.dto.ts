import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CaptureStatus, Verdict } from '../../common/enums';

export class GisDto {
  @ApiPropertyOptional({ example: 58.4, description: 'Longitude (or local grid X)' })
  @IsOptional() @IsNumber() x?: number;

  @ApiPropertyOptional({ example: 23.6, description: 'Latitude (or local grid Y)' })
  @IsOptional() @IsNumber() y?: number;

  @ApiPropertyOptional({ example: 5.2, description: 'Reported fix accuracy, in metres (units TBD, §10.1)' })
  @IsOptional() @IsNumber() accuracy?: number;
}

/**
 * One incoming read record inside the sync batch (spec §4.1).
 * Raw string fields are preserved as-is; unknown/absent optionals are tolerated.
 */
export class ReadRecordDto {
  @ApiProperty({ format: 'uuid', description: 'App-generated idempotency key — the primary key of the stored row' })
  @IsUUID() record_id!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'WFM task id — not unique per read, never used as a key' })
  @IsOptional() @IsUUID() task_id?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() task_type?: string;

  @ApiPropertyOptional({ description: 'Ignored for now — every ingested read is forced to a single fixed account_id (POC)' })
  @IsOptional() @IsString() account_id?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Groups every capture attempt for one meter — the photos the technician discarded via ' +
      'retake and the one they finally submitted all carry the same value (§4.3). Omit for a ' +
      'single-attempt read; the backend then treats the record as its own session.',
  })
  @IsOptional() @IsUUID() capture_session_id?: string;

  @ApiPropertyOptional({
    minimum: 1,
    default: 1,
    description: '1-based position of this photo within its capture session.',
  })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) capture_attempt?: number;

  @ApiPropertyOptional({
    enum: CaptureStatus,
    default: CaptureStatus.FINAL,
    description:
      'FINAL for the attempt the technician submitted, RETAKEN for one they re-shot, ' +
      'ABANDONED for one captured but never resolved. Defaults to FINAL when omitted.',
  })
  @IsOptional() @IsEnum(CaptureStatus) capture_status?: CaptureStatus;

  @ApiPropertyOptional({
    example: 'low_confidence',
    description:
      'Why this attempt never became the submitted read. App-defined open string id (not a ' +
      'fixed enum — unrecognized ids are accepted and stored as-is), e.g. processing_error, ' +
      'unsupported_meter, low_confidence, user_choice, app_closed. Ignored on FINAL records.',
  })
  @IsOptional() @IsString() discard_reason?: string;

  @ApiPropertyOptional({ type: GisDto })
  @IsOptional() @ValidateNested() @Type(() => GisDto) gis_coordinates?: GisDto;

  @ApiPropertyOptional({ description: 'Raw AI value — immutable once stored (§4.2)' })
  @IsOptional() @IsString() ai_serial_number?: string;

  @ApiPropertyOptional({ description: 'Raw AI value — immutable once stored (§4.2)' })
  @IsOptional() @IsString() ai_brandname?: string;

  @ApiPropertyOptional({ description: 'Raw AI value — immutable once stored (§4.2)' })
  @IsOptional() @IsString() ai_read_m3?: string;

  @ApiPropertyOptional({ description: 'Raw AI value — immutable once stored (§4.2)' })
  @IsOptional() @IsString() ai_read_litres?: string;

  @ApiPropertyOptional({ example: 0.98 })
  @IsOptional() @IsNumber() confidence_m3?: number;

  @ApiPropertyOptional({ example: 0.95 })
  @IsOptional() @IsNumber() confidence_litres?: number;

  @ApiPropertyOptional({
    example: 0.87,
    description: 'AI confidence for the serial number, as a 0-1 fraction (character-level OCR confidence)',
  })
  @IsOptional() @IsNumber() confidence_serial?: number;

  @ApiPropertyOptional({
    example: 0.92,
    description:
      'AI confidence for the brand, as a 0-1 fraction — the meter-body detection confidence, ' +
      'since the brand comes from that detection\'s label',
  })
  @IsOptional() @IsNumber() confidence_brand?: number;

  @ApiProperty({ enum: Verdict })
  @IsEnum(Verdict) verdict!: Verdict;

  @ApiPropertyOptional({
    type: [String],
    example: ['serial_painted', 'meter_painted'],
    description:
      'Technician-selected reason id(s), from either of the app\'s two reason pickers ' +
      '(single-select "meter/photo undetectable" or multi-select "report an issue"). ' +
      'App-defined open string ids — not a fixed enum, unrecognized ids are accepted. ' +
      'Omitted for ACCEPTED / clean REVIEW records; non-empty when present. Replaces the ' +
      'old single-value `rejection_reason` / `human_bypass_reason` fields, which the app no longer sends.',
  })
  @IsOptional() @IsArray() @ArrayNotEmpty() @IsString({ each: true }) rejection_reasons?: string[];

  @ApiPropertyOptional({ description: 'Technician-entered correction to the collated read' })
  @IsOptional() @IsString() human_correction_read?: string;

  @ApiPropertyOptional({ description: 'Technician-entered correction to the serial number' })
  @IsOptional() @IsString() human_correction_sn?: string;

  @ApiPropertyOptional({ description: 'Technician-entered correction to the brand' })
  @IsOptional() @IsString() human_correction_brand?: string;

  @ApiPropertyOptional({ description: 'Device-computed final read; backend re-derives + validates (§4.2)' })
  @IsOptional() @IsString() final_correction_read?: string;

  @ApiPropertyOptional({ description: 'Device-computed final serial number; backend re-derives + validates (§4.2)' })
  @IsOptional() @IsString() final_correction_sn?: string;

  @ApiPropertyOptional({ description: 'Device-computed final brand; backend re-derives + validates (§4.2)' })
  @IsOptional() @IsString() final_correction_brand?: string;

  @ApiProperty({ description: 'Path/key of the raw meter image inside the accompanying zip', example: '2026/07/20/DEV-001/raw1.jpg' })
  @IsString() image_path_raw!: string;

  @ApiPropertyOptional({ description: 'Path/key of the annotated meter image inside the accompanying zip' })
  @IsOptional() @IsString() image_path_ann?: string;

  @ApiPropertyOptional({ format: 'date-time', example: '2026-07-20T10:00:00Z' })
  @IsOptional() @IsISO8601() captured_at?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() technician_id?: string;

  @ApiProperty() @IsString() device_id!: string;

  @ApiPropertyOptional({ description: 'Internal/reserved — devices should not need to set this' })
  @IsOptional() @IsBoolean() _ignore?: boolean;
}

import { IsIn, IsInt, IsISO8601, IsOptional, IsString, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { CaptureStatusFilter, CAPTURE_STATUS_FILTER_VALUES, DateField } from '../reads.service';
import { Verdict } from '../../common/enums';

const DATE_FIELD_VALUES: DateField[] = ['captured_at', 'sync_at', 'ingested_at'];

/**
 * Shared query DTO for the dashboard + export endpoints.
 * `date_field` is validated here (not just interpolated raw) because
 * ReadsService.applyRange() splices it directly into a SQL fragment.
 */
export class ReadFilterQueryDto {
  @ApiPropertyOptional({ format: 'date-time', example: '2026-07-01T00:00:00Z' })
  @IsOptional() @IsISO8601() from?: string;

  @ApiPropertyOptional({ format: 'date-time', example: '2026-07-31T23:59:59Z' })
  @IsOptional() @IsISO8601() to?: string;

  @ApiPropertyOptional({ enum: DATE_FIELD_VALUES, default: 'captured_at' })
  @IsOptional() @IsIn(DATE_FIELD_VALUES) date_field?: DateField;

  @ApiPropertyOptional({ enum: Verdict })
  @IsOptional() @IsIn(Object.values(Verdict)) verdict?: Verdict;

  @ApiPropertyOptional({
    enum: CAPTURE_STATUS_FILTER_VALUES,
    default: 'FINAL',
    description:
      'Which capture attempts to include. Defaults to FINAL — the reads technicians actually ' +
      'submitted, one per meter. Pass RETAKEN/ABANDONED to inspect discarded photos, or "all" ' +
      'for every photo captured.',
  })
  @IsOptional() @IsIn(CAPTURE_STATUS_FILTER_VALUES) capture_status?: CaptureStatusFilter;

  @ApiPropertyOptional() @IsOptional() @IsString() account_id?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() device_id?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() technician_id?: string;
}

export class ReadListQueryDto extends ReadFilterQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

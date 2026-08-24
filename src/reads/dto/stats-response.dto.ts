import { ApiProperty } from '@nestjs/swagger';

export class StatsResponseDto {
  @ApiProperty() total!: number;
  @ApiProperty() corrected!: number;
  @ApiProperty({ example: 0.12 }) correction_rate!: number;
  @ApiProperty() final_mismatches!: number;

  @ApiProperty({
    description: 'Count of reads per Verdict value',
    example: { ACCEPTED: 42, REVIEW: 3, REJECTED: 1 },
  })
  by_verdict!: Record<string, number>;

  @ApiProperty({
    description:
      'Count of reads per rejection-reason id. Combines the current rejection_reasons ' +
      'array (a read with N reasons contributes 1 to each id\'s count) with any legacy ' +
      'single-value rejection_reason on rows ingested before the app switched to the array field.',
    example: { serial_painted: 2, meter_painted: 1 },
  })
  by_rejection_reason!: Record<string, number>;

  // Capture-session metrics (§4.3). Each pins capture_status itself, so these read the same
  // whether the caller is filtered to FINAL-only or 'all'.
  @ApiProperty({ description: 'Reads the technician actually submitted (capture_status = FINAL)' })
  submitted_reads!: number;

  @ApiProperty({ description: 'Photos discarded via retake (capture_status = RETAKEN)' })
  retaken_photos!: number;

  @ApiProperty({
    description: 'Photos captured but never resolved — app closed mid-session (capture_status = ABANDONED)',
  })
  abandoned_photos!: number;

  @ApiProperty({ description: 'Distinct capture sessions that needed at least one retake' })
  sessions_with_retakes!: number;

  @ApiProperty({
    example: 0.18,
    description: 'sessions_with_retakes / submitted_reads — share of reads that took more than one photo',
  })
  retake_rate!: number;
}

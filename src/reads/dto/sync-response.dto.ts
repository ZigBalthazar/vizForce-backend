import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IngestStatus } from '../../common/enums';

// Classes (not interfaces) so @nestjs/swagger can introspect them for the
// response schema — plain literals returned by ReadsService/SyncService still
// satisfy these structurally, no behavior change.

// Per-record outcome so the device can update each row independently (spec §3.3).
export class RecordResult {
  @ApiProperty({ format: 'uuid' })
  record_id!: string;

  @ApiProperty({ enum: IngestStatus })
  status!: IngestStatus;

  @ApiPropertyOptional({ description: 'Validation or ingestion error, present only when status = FAILED' })
  detail?: string;
}

export class SyncBatchResponse {
  @ApiProperty() received!: number;
  @ApiProperty() succeeded!: number;
  @ApiProperty() failed!: number;
  @ApiProperty({ type: [RecordResult] }) results!: RecordResult[];
}

import { Body, Controller, Post, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  ApiBody,
  ApiConsumes,
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { SyncService } from './sync.service';
import { SyncBatchResponse } from '../reads/dto/sync-response.dto';
import { GisDto, ReadRecordDto } from '../reads/dto/read-record.dto';

/**
 * Sync ingestion endpoint (spec §3).
 *   POST /api/v1/sync   (multipart/form-data)
 *     - field  'records' : JSON array of up to 50 read records
 *     - file   'images'  : one zip containing the raw+annotated image pairs
 *   Auth: DISABLED for POC (per request).
 *         Re-enable later with @UseGuards(DeviceAuthGuard) — infra kept in src/auth (spec §3.4).
 *   Returns per-record outcomes so the device updates each row independently (§3.3).
 */
@ApiTags('sync')
@ApiExtraModels(ReadRecordDto, GisDto)
@Controller('api/v1/sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Post()
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'images', maxCount: 1 }], {
      storage: memoryStorage(),
      limits: { fileSize: 250 * 1024 * 1024 },
    }),
  )
  @ApiOperation({
    summary: 'Ingest a batch of read records + their image zip (device → backend)',
    description:
      "Auth disabled for POC. 'records' is a JSON-stringified array of ReadRecordDto " +
      "(max SYNC_MAX_BATCH, default 50) — see the ReadRecordDto schema below for its shape " +
      "(multipart/form-data can't express a typed array in a text field directly, so it " +
      "travels as a JSON string). 'images' is one zip containing every image_path_raw / " +
      'image_path_ann referenced by the batch. Idempotent by record_id (§3.5).',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['records', 'images'],
      properties: {
        records: {
          type: 'string',
          description: `JSON-stringified array of ${getSchemaPath(ReadRecordDto)}`,
        },
        images: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOkResponse({ type: SyncBatchResponse })
  async ingest(
    @Body('records') recordsRaw: string,
    @UploadedFiles() files: { images?: Express.Multer.File[] },
  ): Promise<SyncBatchResponse> {
    const zipBuffer = files?.images?.[0]?.buffer;
    return this.sync.ingestBatch(recordsRaw, zipBuffer);
  }
}

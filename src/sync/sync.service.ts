import { BadRequestException, Injectable, Logger, PayloadTooLargeException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import AdmZip from 'adm-zip';
import { ReadsService } from '../reads/reads.service';
import { ReadRecordDto } from '../reads/dto/read-record.dto';
import { RecordResult, SyncBatchResponse } from '../reads/dto/sync-response.dto';
import { IngestStatus } from '../common/enums';

// Defense-in-depth against zip-bomb-style crafted archives: reject a batch whose
// declared uncompressed content is implausibly large, has an implausible
// compression ratio, or contains an implausible number of entries — checked
// against the zip's central directory metadata, so no entry is decompressed
// to perform this check.
const MAX_ZIP_ENTRIES = 200;
const MAX_COMPRESSION_RATIO = 100;

@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);

  constructor(
    private readonly reads: ReadsService,
    private readonly config: ConfigService,
  ) {}

  async ingestBatch(recordsRaw: string | undefined, zipBuffer?: Buffer): Promise<SyncBatchResponse> {
    if (!recordsRaw) {
      throw new BadRequestException("missing 'records' field (JSON array)");
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(recordsRaw);
    } catch {
      throw new BadRequestException("'records' is not valid JSON");
    }
    if (!Array.isArray(parsed)) {
      throw new BadRequestException("'records' must be a JSON array");
    }

    const max = this.config.get<number>('sync.maxBatchSize') ?? 50;
    if (parsed.length > max) {
      throw new BadRequestException(`batch too large: ${parsed.length} > ${max}`);
    }

    const zip = zipBuffer ? new AdmZip(zipBuffer) : null;
    if (zip) this.guardAgainstZipBomb(zip);
    const results: RecordResult[] = [];

    // Sequential: keeps per-record error isolation simple and avoids DB/IO overload.
    for (const raw of parsed) {
      const dto = plainToInstance(ReadRecordDto, raw);
      const errors = await validate(dto, { whitelist: true });
      if (errors.length > 0) {
        const recordId = (raw as any)?.record_id ?? 'unknown';
        results.push({
          record_id: recordId,
          status: IngestStatus.FAILED,
          detail: `validation: ${errors.map((e) => Object.values(e.constraints ?? {}).join(', ')).join('; ')}`,
        });
        continue;
      }

      try {
        results.push(await this.reads.ingestRecord(dto, zip));
      } catch (err: any) {
        this.logger.error(`ingest failed for ${dto.record_id}: ${err?.message}`);
        results.push({ record_id: dto.record_id, status: IngestStatus.FAILED, detail: err?.message ?? 'error' });
      }
    }

    const succeeded = results.filter((r) => r.status === IngestStatus.SUCCESS).length;
    return { received: results.length, succeeded, failed: results.length - succeeded, results };
  }

  private guardAgainstZipBomb(zip: AdmZip): void {
    const entries = zip.getEntries();
    if (entries.length > MAX_ZIP_ENTRIES) {
      throw new BadRequestException(`zip has too many entries: ${entries.length} > ${MAX_ZIP_ENTRIES}`);
    }

    const maxTotal = this.config.get<number>('sync.maxZipUncompressedBytes') ?? 500 * 1024 * 1024;
    let totalUncompressed = 0;
    for (const entry of entries) {
      const { size, compressedSize } = entry.header;
      totalUncompressed += size;
      if (compressedSize > 0 && size / compressedSize > MAX_COMPRESSION_RATIO) {
        throw new BadRequestException(`suspicious compression ratio in zip entry: ${entry.entryName}`);
      }
    }
    if (totalUncompressed > maxTotal) {
      throw new PayloadTooLargeException(
        `zip declares ${totalUncompressed} uncompressed bytes, exceeding cap of ${maxTotal}`,
      );
    }
  }
}

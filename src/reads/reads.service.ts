import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Between, Repository } from 'typeorm';
import AdmZip from 'adm-zip';
import { ReadEntity } from './read.entity';
import { ReadRecordDto } from './dto/read-record.dto';
import { RecordResult } from './dto/sync-response.dto';
import { reconcileFinal } from './final-correction';
import { CaptureStatus, IngestStatus, SyncStatus } from '../common/enums';
import { StorageService } from '../storage/storage.service';

export type DateField = 'captured_at' | 'sync_at' | 'ingested_at';

// Whitelist for ReadFilter.dateField — this is interpolated directly into a raw
// SQL fragment in applyRange(), so anything outside this set must never reach it.
const DATE_FIELDS: ReadonlySet<string> = new Set<DateField>([
  'captured_at',
  'sync_at',
  'ingested_at',
]);

export function isDateField(value: unknown): value is DateField {
  return typeof value === 'string' && DATE_FIELDS.has(value);
}

/**
 * 'all' keeps both FINAL and RETAKEN rows; a CaptureStatus value keeps only that one.
 * Leaving it undefined means FINAL only — see applyRange().
 */
export type CaptureStatusFilter = CaptureStatus | 'all';

export const CAPTURE_STATUS_FILTER_VALUES: readonly CaptureStatusFilter[] = [
  ...Object.values(CaptureStatus),
  'all',
];

export function isCaptureStatusFilter(value: unknown): value is CaptureStatusFilter {
  return typeof value === 'string' && (CAPTURE_STATUS_FILTER_VALUES as readonly string[]).includes(value);
}

export interface ReadFilter {
  from?: Date;
  to?: Date;
  dateField?: DateField;
  verdict?: string;
  account_id?: string;
  device_id?: string;
  technician_id?: string;
  /**
   * Defaults to FINAL-only. Retaken attempts are capture noise for anyone asking
   * "how are the reads doing?" — they'd double-count a single meter and drag every
   * rate down — so callers that want them have to say so explicitly.
   */
  capture_status?: CaptureStatusFilter;
}

@Injectable()
export class ReadsService {
  private readonly logger = new Logger(ReadsService.name);

  constructor(
    @InjectRepository(ReadEntity)
    private readonly repo: Repository<ReadEntity>,
    private readonly storage: StorageService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Idempotently ingest one record + its images (spec §3.5, §4.2, §6).
   * Duplicate record_id → SUCCESS no-op (retried batch whose ack was lost).
   */
  async ingestRecord(dto: ReadRecordDto, zip: AdmZip | null): Promise<RecordResult> {
    // 1. idempotency: already stored → success no-op, never overwrite immutable raw values
    const existing = await this.repo.exists({ where: { record_id: dto.record_id } });
    if (existing) {
      return { record_id: dto.record_id, status: IngestStatus.SUCCESS, detail: 'duplicate (already ingested)' };
    }

    // 2. store image artifacts from the batch zip
    await this.storeImage(zip, dto.image_path_raw, true);
    if (dto.image_path_ann) {
      await this.storeImage(zip, dto.image_path_ann, false);
    }

    // 3. derive/reconcile final_correction_* (raw AI values preserved untouched)
    const sep = this.config.get<string>('readCollationSeparator') ?? '.';
    const final = reconcileFinal(dto, sep);

    // 4. persist. Handle a concurrent-insert race on the record_id PK gracefully.
    const entity = this.repo.create({
      record_id: dto.record_id,
      task_id: dto.task_id ?? null,
      task_type: dto.task_type ?? null,
      // A record sent without capture fields is a session of one — that's what every
      // pre-capture-session app version was effectively producing.
      capture_session_id: dto.capture_session_id ?? null,
      capture_attempt: dto.capture_attempt ?? 1,
      capture_status: dto.capture_status ?? CaptureStatus.FINAL,
      // Meaningless on a submitted read; only ever kept for an attempt that was discarded.
      discard_reason:
        (dto.capture_status ?? CaptureStatus.FINAL) === CaptureStatus.FINAL
          ? null
          : (dto.discard_reason ?? null),
      // POC: all reads forced to a single fixed account_id (per request). Device value ignored for now.
      account_id: this.config.get<string>('account.fixedId') ?? 'POC-ACCOUNT',
      gis_x: dto.gis_coordinates?.x ?? null,
      gis_y: dto.gis_coordinates?.y ?? null,
      gis_accuracy: dto.gis_coordinates?.accuracy ?? null,
      ai_serial_number: dto.ai_serial_number ?? null,
      ai_brandname: dto.ai_brandname ?? null,
      ai_read_m3: dto.ai_read_m3 ?? null,
      ai_read_litres: dto.ai_read_litres ?? null,
      confidence_m3: dto.confidence_m3 ?? null,
      confidence_litres: dto.confidence_litres ?? null,
      confidence_serial: dto.confidence_serial ?? null,
      confidence_brand: dto.confidence_brand ?? null,
      verdict: dto.verdict,
      // rejection_reason / human_bypass_reason are legacy-only (see ReadEntity) and
      // intentionally never written here — the app now sends rejection_reasons instead.
      rejection_reasons: dto.rejection_reasons ?? null,
      human_correction_read: dto.human_correction_read ?? null,
      human_correction_sn: dto.human_correction_sn ?? null,
      human_correction_brand: dto.human_correction_brand ?? null,
      final_correction_read: final.final_correction_read,
      final_correction_sn: final.final_correction_sn,
      final_correction_brand: final.final_correction_brand,
      final_mismatch: final.final_mismatch,
      image_path_raw: dto.image_path_raw,
      image_path_ann: dto.image_path_ann ?? null,
      captured_at: dto.captured_at ? new Date(dto.captured_at) : null,
      technician_id: dto.technician_id ?? null,
      device_id: dto.device_id,
      sync_status: SyncStatus.SYNCED,
      sync_at: new Date(),
    });

    try {
      await this.repo.insert(entity);
    } catch (err: any) {
      // 23505 = unique_violation → another concurrent request won the race; treat as success
      if (err?.code === '23505') {
        return { record_id: dto.record_id, status: IngestStatus.SUCCESS, detail: 'duplicate (race)' };
      }
      throw err;
    }

    return { record_id: dto.record_id, status: IngestStatus.SUCCESS };
  }

  private async storeImage(zip: AdmZip | null, relPath: string, required: boolean): Promise<void> {
    if (!zip) {
      if (required) throw new Error('image payload (zip) missing from batch');
      return;
    }
    const entry = zip.getEntry(relPath) ?? this.findByBasename(zip, relPath);
    if (!entry) {
      if (required) throw new Error(`image not found in zip: ${relPath}`);
      return;
    }
    await this.storage.save(relPath, entry.getData());
  }

  private findByBasename(zip: AdmZip, relPath: string): AdmZip.IZipEntry | null {
    const base = relPath.split('/').pop();
    return zip.getEntries().find((e) => e.entryName.split('/').pop() === base) ?? null;
  }

  // ---------- dashboard / export queries ----------

  private applyRange(qb: any, f: ReadFilter) {
    // Defense in depth: dateField ultimately gets interpolated into raw SQL below,
    // so it must be re-validated against the whitelist here even though callers
    // (dashboard/export controllers) are expected to have already validated it.
    const field = f.dateField && isDateField(f.dateField) ? f.dateField : 'captured_at';
    if (f.from && f.to) qb.andWhere(`r.${field} BETWEEN :from AND :to`, { from: f.from, to: f.to });
    else if (f.from) qb.andWhere(`r.${field} >= :from`, { from: f.from });
    else if (f.to) qb.andWhere(`r.${field} <= :to`, { to: f.to });
    if (f.verdict) qb.andWhere('r.verdict = :verdict', { verdict: f.verdict });
    if (f.account_id) qb.andWhere('r.account_id = :account_id', { account_id: f.account_id });
    if (f.device_id) qb.andWhere('r.device_id = :device_id', { device_id: f.device_id });
    if (f.technician_id) qb.andWhere('r.technician_id = :technician_id', { technician_id: f.technician_id });
    // Absent => FINAL only. 'all' is the only way to let RETAKEN rows through.
    const captureStatus = f.capture_status ?? CaptureStatus.FINAL;
    if (captureStatus !== 'all') {
      qb.andWhere('r.capture_status = :capture_status', { capture_status: captureStatus });
    }
    return qb;
  }

  async list(filter: ReadFilter, page = 1, limit = 50) {
    const qb = this.applyRange(this.repo.createQueryBuilder('r'), filter)
      .orderBy('r.captured_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);
    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async getById(record_id: string): Promise<ReadEntity> {
    const row = await this.repo.findOne({ where: { record_id } });
    if (!row) throw new NotFoundException(`read ${record_id} not found`);
    return row;
  }

  /**
   * Every capture attempt that belongs with [read] — the photos the technician discarded
   * plus the one they submitted — in the order they were taken.
   *
   * Deliberately not filtered by capture_status: showing a read in isolation hides that the
   * technician needed four tries to get it, which is exactly what this data is for. Returns
   * just [read] for rows ingested before the app sent a session id.
   */
  async listSessionAttempts(read: ReadEntity): Promise<ReadEntity[]> {
    if (!read.capture_session_id) return [read];
    return this.repo.find({
      where: { capture_session_id: read.capture_session_id },
      order: { capture_attempt: 'ASC' },
    });
  }

  async getImageBytes(record_id: string, kind: 'raw' | 'ann'): Promise<Buffer> {
    const row = await this.getById(record_id);
    const rel = kind === 'raw' ? row.image_path_raw : row.image_path_ann;
    if (!rel) throw new NotFoundException(`no ${kind} image for ${record_id}`);
    return this.storage.read(rel);
  }

  async stats(filter: ReadFilter) {
    const verdictRows = await this.applyRange(
      this.repo.createQueryBuilder('r').select('r.verdict', 'verdict').addSelect('COUNT(*)', 'count').groupBy('r.verdict'),
      filter,
    ).getRawMany();

    // Dual-read: pre-migration rows only ever have the legacy single-value
    // rejection_reason column set; post-migration rows only ever have the new
    // rejection_reasons array. Combine both into one id -> count breakdown.
    const legacyReasonRows = await this.applyRange(
      this.repo
        .createQueryBuilder('r')
        .select('r.rejection_reason', 'reason')
        .addSelect('COUNT(*)', 'count')
        .where('r.rejection_reason IS NOT NULL')
        .groupBy('r.rejection_reason'),
      filter,
    ).getRawMany();

    const arrayReasonRows: { reasons: string[] | null }[] = await this.applyRange(
      this.repo
        .createQueryBuilder('r')
        .select('r.rejection_reasons', 'reasons')
        .where('r.rejection_reasons IS NOT NULL'),
      filter,
    ).getRawMany();

    const byRejectionReason: Record<string, number> = {};
    for (const row of legacyReasonRows) {
      byRejectionReason[row.reason] = (byRejectionReason[row.reason] ?? 0) + Number(row.count);
    }
    for (const row of arrayReasonRows) {
      for (const reason of row.reasons ?? []) {
        byRejectionReason[reason] = (byRejectionReason[reason] ?? 0) + 1;
      }
    }

    const total = await this.applyRange(this.repo.createQueryBuilder('r'), filter).getCount();
    const corrected = await this.applyRange(
      this.repo
        .createQueryBuilder('r')
        .where("COALESCE(r.human_correction_read,'') <> '' OR COALESCE(r.human_correction_sn,'') <> '' OR COALESCE(r.human_correction_brand,'') <> ''"),
      filter,
    ).getCount();
    const mismatches = await this.applyRange(
      this.repo.createQueryBuilder('r').where('r.final_mismatch = true'),
      filter,
    ).getCount();

    const retake = await this.retakeStats(filter);

    return {
      total,
      corrected,
      correction_rate: total ? corrected / total : 0,
      final_mismatches: mismatches,
      by_verdict: Object.fromEntries(verdictRows.map((v) => [v.verdict, Number(v.count)])),
      by_rejection_reason: byRejectionReason,
      ...retake,
    };
  }

  /**
   * How often technicians had to re-shoot a meter, over the same range/filters.
   *
   * Each sub-query pins capture_status itself rather than inheriting the caller's, so these
   * numbers mean the same thing whether the caller is looking at FINAL-only or 'all' — the
   * rate would otherwise change just because someone toggled a view filter.
   */
  private async retakeStats(filter: ReadFilter) {
    const submitted = await this.applyRange(this.repo.createQueryBuilder('r'), {
      ...filter,
      capture_status: CaptureStatus.FINAL,
    }).getCount();

    const retaken = await this.applyRange(this.repo.createQueryBuilder('r'), {
      ...filter,
      capture_status: CaptureStatus.RETAKEN,
    }).getCount();

    const abandoned = await this.applyRange(this.repo.createQueryBuilder('r'), {
      ...filter,
      capture_status: CaptureStatus.ABANDONED,
    }).getCount();

    const sessionRow = await this.applyRange(
      this.repo
        .createQueryBuilder('r')
        .select('COUNT(DISTINCT r.capture_session_id)', 'count')
        .where('r.capture_session_id IS NOT NULL'),
      { ...filter, capture_status: CaptureStatus.RETAKEN },
    ).getRawOne();
    const sessions_with_retakes = Number((sessionRow as { count?: string } | undefined)?.count ?? 0);

    return {
      submitted_reads: submitted,
      retaken_photos: retaken,
      abandoned_photos: abandoned,
      sessions_with_retakes,
      // Share of submitted reads that took the technician more than one photo.
      retake_rate: submitted ? sessions_with_retakes / submitted : 0,
    };
  }

  /** Paged iterator over the date range for CSV export (streams to avoid loading everything). */
  async *iterateForExport(filter: ReadFilter, chunk = 1000): AsyncGenerator<ReadEntity[]> {
    let page = 1;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const qb = this.applyRange(this.repo.createQueryBuilder('r'), filter)
        .orderBy('r.captured_at', 'ASC')
        .skip((page - 1) * chunk)
        .take(chunk);
      const rows = await qb.getMany();
      if (rows.length === 0) break;
      yield rows;
      if (rows.length < chunk) break;
      page += 1;
    }
  }
}

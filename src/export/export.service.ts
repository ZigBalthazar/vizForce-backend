import { Injectable } from '@nestjs/common';
import { Response } from 'express';
import { ReadsService, ReadFilter } from '../reads/reads.service';
import { ReadEntity } from '../reads/read.entity';

// Column order for the CSV export (spec §4.1 schema, §7).
const COLUMNS: (keyof ReadEntity)[] = [
  'record_id', 'task_id', 'task_type', 'account_id',
  'capture_session_id', 'capture_attempt', 'capture_status', 'discard_reason',
  'gis_x', 'gis_y', 'gis_accuracy',
  'ai_serial_number', 'ai_brandname', 'ai_read_m3', 'ai_read_litres',
  'confidence_m3', 'confidence_litres', 'confidence_serial', 'confidence_brand',
  // rejection_reason / human_bypass_reason are legacy single-value columns, only ever
  // populated on rows ingested before the app switched to rejection_reasons (array).
  'verdict', 'rejection_reason', 'human_bypass_reason', 'rejection_reasons',
  'human_correction_read', 'human_correction_sn', 'human_correction_brand',
  'final_correction_read', 'final_correction_sn', 'final_correction_brand', 'final_mismatch',
  'image_path_raw', 'image_path_ann',
  'captured_at', 'technician_id', 'device_id',
  'sync_status', 'sync_at', 'ingested_at',
];

// Leading =, +, -, @, tab or CR are how spreadsheet apps (Excel, Sheets) detect
// a formula; free-text fields here (human corrections, technician_id, ...) can
// contain attacker/user-controlled text, so prefix with a "'" to force
// text-mode and neutralize formula injection when this CSV is opened later.
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  // rejection_reasons is a Postgres text[] — flatten to one cell (CSV has no array type).
  let s = value instanceof Date ? value.toISOString() : Array.isArray(value) ? value.join('; ') : String(value);
  if (FORMULA_TRIGGER.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

@Injectable()
export class ExportService {
  constructor(private readonly reads: ReadsService) {}

  /** Stream a CSV of all reads in the date range straight to the HTTP response. */
  async streamCsv(res: Response, filter: ReadFilter): Promise<void> {
    const fname = `vizforce_reads_${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);

    res.write(COLUMNS.join(',') + '\r\n');
    for await (const chunk of this.reads.iterateForExport(filter)) {
      for (const row of chunk) {
        res.write(COLUMNS.map((c) => csvCell((row as any)[c])).join(',') + '\r\n');
      }
    }
    res.end();
  }
}

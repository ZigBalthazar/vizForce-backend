import { Controller, Get, Logger, NotFoundException, Param, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import {
  ReadsService,
  ReadFilter,
  DateField,
  isDateField,
  CaptureStatusFilter,
  isCaptureStatusFilter,
} from '../reads/reads.service';
import { collateRead } from '../reads/final-correction';
import { ReadEntity } from '../reads/read.entity';
import { CaptureStatus, Verdict } from '../common/enums';

const DEFAULT_RANGE_DAYS = 30;
const VERDICT_VALUES: string[] = Object.values(Verdict);

interface RawQuery {
  from?: string;
  to?: string;
  date_field?: string;
  verdict?: string;
  capture_status?: string;
  account_id?: string;
  device_id?: string;
  technician_id?: string;
  page?: string;
  limit?: string;
}

interface ParsedFilters {
  filter: ReadFilter;
  range: { from: Date; to: Date };
  viewModel: {
    fromInput: string;
    toInput: string;
    date_field: DateField;
    verdict: string;
    capture_status: CaptureStatusFilter;
    account_id: string;
    device_id: string;
    technician_id: string;
  };
  queryParams: Record<string, string | undefined>;
}

interface Delta {
  label: string;
  direction: 'up' | 'down' | 'flat';
  tone: 'good' | 'bad' | 'neutral';
}

/** Relative % change, vs the same-length period immediately before `from`. */
function computeDelta(current: number, previous: number, goodDirection: 'up' | 'down' | 'neutral'): Delta {
  if (previous === 0 && current === 0) return { label: 'No change', direction: 'flat', tone: 'neutral' };
  if (previous === 0) {
    return { label: 'New', direction: 'up', tone: goodDirection === 'neutral' ? 'neutral' : goodDirection === 'up' ? 'good' : 'bad' };
  }
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return { label: 'No change', direction: 'flat', tone: 'neutral' };
  const direction: 'up' | 'down' = pct > 0 ? 'up' : 'down';
  const tone = goodDirection === 'neutral' ? 'neutral' : direction === goodDirection ? 'good' : 'bad';
  return { label: `${pct > 0 ? '+' : ''}${pct}%`, direction, tone };
}

/** Percentage-point change for a 0-1 rate — more meaningful than a relative % for a rate. */
function computeRateDelta(current: number, previous: number, goodDirection: 'up' | 'down'): Delta {
  const diffPp = Math.round((current - previous) * 1000) / 10;
  if (diffPp === 0) return { label: 'No change', direction: 'flat', tone: 'neutral' };
  const direction: 'up' | 'down' = diffPp > 0 ? 'up' : 'down';
  const tone = direction === goodDirection ? 'good' : 'bad';
  return { label: `${diffPp > 0 ? '+' : ''}${diffPp}pp`, direction, tone };
}

const toYmd = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * Coordinates as the raw numbers they are, each on its own, rather than one prose string.
 * `x` is longitude and `y` is latitude (the device's own naming) — spelled out here because
 * that's the reverse of the usual "lat, lng" reading order and silently swapping them on a map
 * is the kind of mistake nobody notices.
 */
function gisView(read: ReadEntity) {
  const hasFix = read.gis_x !== null && read.gis_y !== null;
  return {
    hasFix,
    longitude: read.gis_x,
    latitude: read.gis_y,
    accuracy: read.gis_accuracy,
    // Ready to paste into a map search, which wants latitude first.
    latLngPair: hasFix ? `${read.gis_y}, ${read.gis_x}` : null,
  };
}

/**
 * The three legs of a read, each with its own AI confidence. confidence_m3 / confidence_litres
 * both describe the index and the device sends the same value for each, so the index shows once —
 * unless they actually differ, in which case both are worth seeing.
 */
function confidenceView(read: ReadEntity) {
  const rows: { label: string; value: number }[] = [];
  const push = (label: string, value: number | null) => {
    if (typeof value === 'number' && Number.isFinite(value)) rows.push({ label, value });
  };
  push('Brand', read.confidence_brand);
  push('Serial number', read.confidence_serial);
  push('Index', read.confidence_m3);
  if (
    typeof read.confidence_litres === 'number' &&
    read.confidence_litres !== read.confidence_m3
  ) {
    push('Index (litres)', read.confidence_litres);
  }
  return rows;
}

/** '' from an empty <select>/<input> means "not set", same as the field being absent. */
const clean = (v?: string): string | undefined => {
  const t = v?.trim();
  return t ? t : undefined;
};

const parseDateOrUndefined = (v?: string): Date | undefined => {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    qs.set(key, String(value));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

/**
 * Server-rendered admin dashboard (Handlebars views under src/views), reusing
 * ReadsService directly rather than calling the JSON API over HTTP.
 * Same POC posture as the rest of the app: unauthenticated for now.
 *
 * Deliberately does NOT bind @Query() to the API's ReadFilterQueryDto: that
 * DTO's class-validator rules (@IsIn, @IsISO8601, ...) treat an empty string
 * as present-but-invalid rather than absent, so a plain HTML form — which
 * submits every field even ones left blank — would 400 on every "clear this
 * filter" case. Parsing here is deliberately lenient: bad/blank input just
 * falls back to a default rather than failing the request.
 */
@ApiExcludeController()
@Controller('ui')
export class WebController {
  private readonly logger = new Logger(WebController.name);

  constructor(
    private readonly reads: ReadsService,
    private readonly config: ConfigService,
  ) {}

  private parseFilters(q: RawQuery): ParsedFilters {
    const now = new Date();
    const defaultFrom = new Date(now.getTime() - DEFAULT_RANGE_DAYS * 24 * 60 * 60 * 1000);

    const from = parseDateOrUndefined(q.from) ?? defaultFrom;
    const to = parseDateOrUndefined(q.to) ?? now;
    const dateField: DateField = isDateField(q.date_field) ? q.date_field : 'captured_at';
    const verdict = q.verdict && VERDICT_VALUES.includes(q.verdict) ? q.verdict : undefined;
    // Unlike the other filters, blank/invalid doesn't mean "no filter" here — the dashboard's
    // baseline is submitted reads only, so anything unrecognized falls back to FINAL.
    const capture_status: CaptureStatusFilter = isCaptureStatusFilter(q.capture_status)
      ? q.capture_status
      : CaptureStatus.FINAL;
    const account_id = clean(q.account_id);
    const device_id = clean(q.device_id);
    const technician_id = clean(q.technician_id);

    return {
      filter: { from, to, dateField, verdict, capture_status, account_id, device_id, technician_id },
      range: { from, to },
      viewModel: {
        fromInput: toYmd(from),
        toInput: toYmd(to),
        date_field: dateField,
        verdict: verdict ?? '',
        capture_status,
        account_id: account_id ?? '',
        device_id: device_id ?? '',
        technician_id: technician_id ?? '',
      },
      queryParams: {
        from: from.toISOString(),
        to: to.toISOString(),
        date_field: dateField,
        verdict,
        capture_status,
        account_id,
        device_id,
        technician_id,
      },
    };
  }

  @Get()
  root(@Res() res: Response) {
    res.redirect('/ui/dashboard');
  }

  @Get('dashboard')
  async dashboard(@Query() q: RawQuery, @Res() res: Response) {
    const { filter, range, viewModel, queryParams } = this.parseFilters(q);
    const exportHref = `/api/v1/export/csv${buildQuery(queryParams)}`;

    try {
      const stats = await this.reads.stats(filter);
      const correctionRatePct = Math.round((stats.correction_rate ?? 0) * 1000) / 10;
      const retakeRatePct = Math.round((stats.retake_rate ?? 0) * 1000) / 10;

      // Period-over-period: same-length window immediately before the
      // current one, other filters held constant.
      const durationMs = range.to.getTime() - range.from.getTime();
      const prevFilter: ReadFilter = {
        ...filter,
        from: new Date(range.from.getTime() - durationMs),
        to: range.from,
      };
      const prevStats = await this.reads.stats(prevFilter).catch(() => null);
      const deltas = prevStats && {
        total: computeDelta(stats.total, prevStats.total, 'neutral'),
        correctionRate: computeRateDelta(stats.correction_rate, prevStats.correction_rate, 'down'),
        mismatches: computeDelta(stats.final_mismatches, prevStats.final_mismatches, 'down'),
        retakeRate: computeRateDelta(stats.retake_rate, prevStats.retake_rate, 'down'),
      };

      res.render('dashboard', {
        filters: viewModel,
        exportHref,
        stats,
        correctionRatePct,
        retakeRatePct,
        deltas,
        hasByVerdict: Object.keys(stats.by_verdict ?? {}).length > 0,
        hasByRejectionReason: Object.keys(stats.by_rejection_reason ?? {}).length > 0,
      });
    } catch (err) {
      this.logger.error(`dashboard load failed: ${(err as Error)?.message}`, (err as Error)?.stack);
      res.render('dashboard', {
        filters: viewModel,
        exportHref,
        stats: {
          total: 0, corrected: 0, correction_rate: 0, final_mismatches: 0,
          by_verdict: {}, by_rejection_reason: {},
          submitted_reads: 0, retaken_photos: 0, abandoned_photos: 0,
          sessions_with_retakes: 0, retake_rate: 0,
        },
        correctionRatePct: 0,
        retakeRatePct: 0,
        deltas: null,
        hasByVerdict: false,
        hasByRejectionReason: false,
        error: 'Could not load dashboard data. Please try again.',
      });
    }
  }

  @Get('reads')
  async list(@Query() q: RawQuery, @Res() res: Response) {
    const { filter, viewModel, queryParams } = this.parseFilters(q);
    const page = Math.max(parseInt(q.page ?? '1', 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(q.limit ?? '50', 10) || 50, 1), 200);
    const exportHref = `/api/v1/export/csv${buildQuery(queryParams)}`;

    try {
      const result = await this.reads.list(filter, page, limit);

      res.render('reads-list', {
        filters: viewModel,
        exportHref,
        items: result.items,
        hasItems: result.items.length > 0,
        total: result.total,
        page: result.page,
        pages: Math.max(result.pages, 1),
        hasPrev: result.page > 1,
        hasNext: result.page < result.pages,
        prevHref: `/ui/reads${buildQuery({ ...queryParams, page: result.page - 1, limit })}`,
        nextHref: `/ui/reads${buildQuery({ ...queryParams, page: result.page + 1, limit })}`,
      });
    } catch (err) {
      this.logger.error(`reads list load failed: ${(err as Error)?.message}`, (err as Error)?.stack);
      res.render('reads-list', {
        filters: viewModel,
        exportHref,
        items: [],
        hasItems: false,
        total: 0,
        page: 1,
        pages: 1,
        hasPrev: false,
        hasNext: false,
        prevHref: '/ui/reads',
        nextHref: '/ui/reads',
        error: 'Could not load reads. Please try again.',
      });
    }
  }

  @Get('reads/:id')
  async detail(@Param('id') id: string, @Res() res: Response) {
    try {
      const read = await this.reads.getById(id);
      const sep = this.config.get<string>('readCollationSeparator') ?? '.';
      const aiReadDisplay = collateRead(read.ai_read_m3, read.ai_read_litres, sep) || null;

      // Every photo the technician took for this meter, each with its own coordinates and
      // confidences — a retaken shot's numbers are the whole point of keeping it.
      const attempts = await this.reads.listSessionAttempts(read);
      const sessionAttempts = attempts.map((a) => ({
        record_id: a.record_id,
        capture_attempt: a.capture_attempt,
        capture_status: a.capture_status,
        discard_reason: a.discard_reason,
        verdict: a.verdict,
        captured_at: a.captured_at,
        isCurrent: a.record_id === read.record_id,
        gis: gisView(a),
        confidences: confidenceView(a),
      }));

      res.render('read-detail', {
        read,
        gis: gisView(read),
        confidences: confidenceView(read),
        aiReadDisplay,
        sessionAttempts,
        hasSession: attempts.length > 1,
        attemptCount: attempts.length,
      });
    } catch (err) {
      if (err instanceof NotFoundException) {
        res.status(404).render('read-not-found', { id });
        return;
      }
      this.logger.error(`read detail load failed for ${id}: ${(err as Error)?.message}`, (err as Error)?.stack);
      res.status(500).render('read-not-found', {
        id,
        error: 'Could not load this read. Please try again.',
      });
    }
  }
}

import { Controller, Get, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { ApiOperation, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ExportService } from './export.service';
import { ReadFilter } from '../reads/reads.service';
import { ReadFilterQueryDto } from '../reads/dto/read-filter-query.dto';

const parseDate = (v?: string): Date | undefined => (v ? new Date(v) : undefined);

/**
 * CSV export over a date range (spec §7). Backend-only.
 * Auth: DISABLED for POC (per request). Re-enable with @UseGuards(AdminGuard) later (spec §9).
 *   GET /api/v1/export/csv?from=&to=&date_field=captured_at
 */
@ApiTags('export')
@Controller('api/v1/export')
export class ExportController {
  constructor(private readonly exportService: ExportService) {}

  @Get('csv')
  @ApiOperation({
    summary: 'Stream the full reads schema as CSV over a date range',
    description:
      'The app never generates CSV; this is backend-only (spec §7). Streamed, not buffered. ' +
      'Unlike the dashboard, this defaults to capture_status=all: an export is a raw dump for ' +
      'analysis/training, where the discarded capture attempts are the point. Pass ' +
      'capture_status=FINAL for submitted reads only.',
  })
  @ApiProduces('text/csv')
  @ApiResponse({ status: 200, description: 'CSV file, one row per read, header row included' })
  async csv(@Query() q: ReadFilterQueryDto, @Res() res: Response) {
    const filter: ReadFilter = {
      from: parseDate(q.from),
      to: parseDate(q.to),
      dateField: q.date_field ?? 'captured_at',
      verdict: q.verdict,
      // Deliberately diverges from the dashboard's FINAL-only default — see the description above.
      capture_status: q.capture_status ?? 'all',
      account_id: q.account_id,
      device_id: q.device_id,
      technician_id: q.technician_id,
    };
    await this.exportService.streamCsv(res, filter);
  }
}

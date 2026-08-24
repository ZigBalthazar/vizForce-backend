import { Controller, Get, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ReadsService, ReadFilter } from '../reads/reads.service';
import { ReadFilterQueryDto, ReadListQueryDto } from '../reads/dto/read-filter-query.dto';
import { StatsResponseDto } from '../reads/dto/stats-response.dto';
import { PaginatedReadsDto } from '../reads/dto/paginated-reads.dto';
import { ReadEntity } from '../reads/read.entity';

const parseDate = (v?: string): Date | undefined => (v ? new Date(v) : undefined);

/**
 * Dashboard read APIs (spec §8).
 * Auth: DISABLED for POC (per request). Re-enable with @UseGuards(AdminGuard) later (spec §9).
 */
@ApiTags('dashboard')
@Controller('api/v1/dashboard')
export class DashboardController {
  constructor(private readonly reads: ReadsService) {}

  private filter(q: ReadFilterQueryDto): ReadFilter {
    return {
      from: parseDate(q.from),
      to: parseDate(q.to),
      dateField: q.date_field ?? 'captured_at',
      verdict: q.verdict,
      capture_status: q.capture_status,
      account_id: q.account_id,
      device_id: q.device_id,
      technician_id: q.technician_id,
    };
  }

  @Get('stats')
  @ApiOperation({ summary: 'Aggregate counts by verdict / rejection reason, correction rate, mismatch count' })
  @ApiOkResponse({ type: StatsResponseDto })
  stats(@Query() q: ReadFilterQueryDto) {
    return this.reads.stats(this.filter(q));
  }

  @Get('reads')
  @ApiOperation({ summary: 'Filterable, paginated list of reads' })
  @ApiOkResponse({ type: PaginatedReadsDto })
  list(@Query() q: ReadListQueryDto) {
    return this.reads.list(this.filter(q), q.page ?? 1, q.limit ?? 50);
  }

  @Get('reads/:id')
  @ApiOperation({ summary: 'Fetch a single read by record_id' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ReadEntity })
  @ApiResponse({ status: 404, description: 'No read with this record_id' })
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.reads.getById(id);
  }

  @Get('reads/:id/image/:kind')
  @ApiOperation({ summary: 'Fetch the raw or annotated meter image for a read' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'kind', enum: ['raw', 'ann'] })
  @ApiProduces('image/jpeg')
  @ApiResponse({ status: 200, description: 'Raw JPEG bytes' })
  @ApiResponse({ status: 404, description: 'No read, or no image of this kind, for this record_id' })
  async image(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('kind') kind: 'raw' | 'ann',
    @Res() res: Response,
  ) {
    const bytes = await this.reads.getImageBytes(id, kind === 'ann' ? 'ann' : 'raw');
    res.setHeader('Content-Type', 'image/jpeg');
    res.send(bytes);
  }
}

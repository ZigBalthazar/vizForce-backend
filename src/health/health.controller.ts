import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { HealthCheck, HealthCheckService, TypeOrmHealthIndicator } from '@nestjs/terminus';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

/**
 * Liveness/readiness probe target for load balancers / orchestrators.
 * Unauthenticated by design — it reports process + DB reachability only,
 * no application data. Exempt from rate limiting since probes poll frequently
 * from multiple nodes.
 */
@ApiTags('health')
@Controller('health')
@SkipThrottle()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: TypeOrmHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  @ApiOperation({ summary: 'DB-connectivity liveness/readiness probe' })
  check() {
    return this.health.check([() => this.db.pingCheck('database')]);
  }
}

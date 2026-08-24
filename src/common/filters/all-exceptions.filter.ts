import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Request, Response } from 'express';

/**
 * Catches everything so every error response has a consistent, safe shape.
 * HttpException messages are curated by the code that threw them, so they pass
 * through as-is. Anything else (DB errors, unexpected throws) is logged with
 * its stack server-side but never echoed to the client — only "Internal server
 * error" is, so a stray Postgres error message can't leak schema/query details.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    const isHttp = exception instanceof HttpException;
    const status = isHttp ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const body = isHttp ? exception.getResponse() : 'Internal server error';

    if (!isHttp) {
      const err = exception as Error;
      this.logger.error(`${req.method} ${req.url} -> unhandled error: ${err?.message}`, err?.stack);
    } else if (status >= 500) {
      this.logger.error(`${req.method} ${req.url} -> ${status}: ${JSON.stringify(body)}`);
    }

    const payload =
      typeof body === 'object' && body !== null
        ? body
        : { statusCode: status, message: body };

    res.status(status).json({
      ...payload,
      statusCode: status,
      path: req.url,
      timestamp: new Date().toISOString(),
    });
  }
}

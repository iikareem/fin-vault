import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

export class WidgetRateLimitException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    super('Too many requests', 429);
  }
}

const ERRORS: Record<number, { code: string; message: string }> = {
  401: { code: 'unauthorized', message: 'Missing or invalid widget token' },
  403: { code: 'forbidden', message: 'No personal space for this account' },
  429: { code: 'rate_limited', message: 'Too many requests. Try again later' },
  500: { code: 'server_error', message: 'Something went wrong' },
};

/** Contract error shape, for the widget summary endpoint only. */
@Catch()
export class WidgetErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Widget');

  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const thrown = error instanceof HttpException ? error.getStatus() : 500;
    const status = ERRORS[thrown] ? thrown : 500;
    if (status === 500) {
      // Name only: messages from the database can include query values.
      this.logger.error(
        `Widget summary failed: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
    }
    if (error instanceof WidgetRateLimitException) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(status).json({ error: ERRORS[status] });
  }
}

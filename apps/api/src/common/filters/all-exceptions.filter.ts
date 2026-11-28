import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { toErrorBody } from '../errors/error-mapper';

/**
 * Filter global agar semua error HTTP memakai format CONVENTIONS §4.
 * Error tak terduga dicatat lengkap di server, tetapi klien hanya menerima
 * pesan generik tanpa stack trace.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();
    const { status, body } = toErrorBody(exception);

    if (!(exception instanceof HttpException)) {
      const detail = exception instanceof Error ? exception.stack ?? exception.message : String(exception);
      this.logger.error(`Unhandled error pada ${request.method} ${request.url}: ${detail}`);
    } else if (status >= 500) {
      this.logger.error(`${request.method} ${request.url} -> ${status}: ${exception.message}`);
    }

    response.status(status).json(body);
  }
}

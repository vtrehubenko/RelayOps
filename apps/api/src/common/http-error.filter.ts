import { ArgumentsHost, Catch, HttpException, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const statusCode = error instanceof HttpException ? error.getStatus() : 500;
    const body = error instanceof HttpException ? error.getResponse() : null;
    const details = typeof body === 'object' && body !== null ? body : {};
    const detail =
      'message' in details && typeof details.message === 'string'
        ? details.message
        : typeof body === 'string'
          ? body
          : 'An unexpected error occurred.';
    const message =
      statusCode === 404 && detail.startsWith('Cannot ') ? 'Route not found.' : detail;
    response
      .status(statusCode)
      .json({ statusCode, message, ...('errors' in details ? { errors: details.errors } : {}) });
  }
}

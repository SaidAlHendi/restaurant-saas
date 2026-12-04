import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { MulterError } from 'multer';
import { ZodValidationException } from 'nestjs-zod';
import { ZodError } from 'zod';

import { Sentry } from '../observability/sentry';
import { AppError } from './app-errors';

type AppErrorShape = {
  code: string;
  message: string;
  statusCode: number;
  details: Record<string, unknown>;
};

function asAppError(exception: unknown): AppErrorShape | null {
  if (exception instanceof AppError) {
    return {
      code: exception.code,
      message: exception.message,
      statusCode: exception.statusCode,
      details: exception.details,
    };
  }
  if (typeof exception !== 'object' || exception === null) {
    return null;
  }
  if (!('statusCode' in exception && 'code' in exception && 'message' in exception)) {
    return null;
  }
  const row = exception as {
    statusCode: unknown;
    code: unknown;
    message: unknown;
    details?: unknown;
  };
  if (
    typeof row.statusCode !== 'number' ||
    typeof row.code !== 'string' ||
    typeof row.message !== 'string'
  ) {
    return null;
  }
  return {
    code: row.code,
    message: row.message,
    statusCode: row.statusCode,
    details:
      typeof row.details === 'object' && row.details !== null
        ? (row.details as Record<string, unknown>)
        : {},
  };
}

function messageFromHttpException(exception: HttpException): string {
  const body = exception.getResponse();
  if (typeof body === 'string') {
    return body;
  }
  if (typeof body !== 'string' && 'message' in body) {
    const raw = body.message;
    if (typeof raw === 'string') {
      return raw;
    }
    if (Array.isArray(raw)) {
      return raw.map(String).join(', ');
    }
  }
  return exception.message;
}

function detailsFromHttpBody(body: string | object): Record<string, unknown> {
  if (typeof body === 'string') {
    return {};
  }
  return { ...(body as Record<string, unknown>) };
}

/** The 4xx status a plain error carries (for example body-parser's malformed JSON), if any. */
function clientErrorStatus(exception: unknown): number | null {
  if (typeof exception !== 'object' || exception === null) {
    return null;
  }
  for (const value of [Reflect.get(exception, 'status'), Reflect.get(exception, 'statusCode')]) {
    if (typeof value === 'number' && value >= 400 && value <= 499) {
      return value;
    }
  }
  return null;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    const appError = asAppError(exception);
    if (appError) {
      if (appError.statusCode >= 500) {
        Sentry.captureException(exception);
      }
      response.status(appError.statusCode).json({
        error: {
          code: appError.code,
          message: appError.message,
          details: appError.details,
        },
      });
      return;
    }

    if (exception instanceof MulterError && exception.code === 'LIMIT_FILE_SIZE') {
      response.status(HttpStatus.BAD_REQUEST).json({
        error: {
          code: 'FILE_TOO_LARGE',
          message: 'File exceeds maximum size',
          details: {},
        },
      });
      return;
    }

    if (exception instanceof ZodValidationException) {
      const zodError = exception.getZodError();
      const issues = zodError instanceof ZodError ? zodError.issues : [];
      response.status(HttpStatus.BAD_REQUEST).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Validation failed',
          details: { issues },
        },
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status === 413) {
        response.status(HttpStatus.BAD_REQUEST).json({
          error: {
            code: 'FILE_TOO_LARGE',
            message: 'File exceeds maximum size',
            details: {},
          },
        });
        return;
      }
      if (status >= 500) {
        Sentry.captureException(exception);
      }
      const body = exception.getResponse();
      response.status(status).json({
        error: {
          code: 'HTTP_ERROR',
          message: messageFromHttpException(exception),
          details: detailsFromHttpBody(body),
        },
      });
      return;
    }

    // body-parser rejects an oversized JSON body with a plain error (status 413), not an HttpException.
    if (
      typeof exception === 'object' &&
      exception !== null &&
      (Reflect.get(exception, 'status') === 413 || Reflect.get(exception, 'statusCode') === 413)
    ) {
      response.status(HttpStatus.PAYLOAD_TOO_LARGE).json({
        error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large', details: {} },
      });
      return;
    }

    // A plain error carrying a 4xx status (for example a malformed JSON body from body-parser) is
    // the client's mistake: answer with that status, and do not log it as an error or report it.
    const clientStatus = clientErrorStatus(exception);
    if (clientStatus !== null) {
      response.status(clientStatus).json({
        error: {
          code: 'INVALID_REQUEST',
          message: 'The request could not be processed',
          details: {},
        },
      });
      return;
    }

    // Unexpected error (the response below hides the cause), so log it, otherwise it is invisible in production.
    this.logger.error(
      exception instanceof Error ? `${exception.name}: ${exception.message}` : String(exception),
      exception instanceof Error ? exception.stack : undefined,
    );

    Sentry.captureException(exception);

    const exposeCause =
      process.env['NODE_ENV'] === 'development' || process.env['NODE_ENV'] === 'test';
    const devDetails =
      exposeCause && exception instanceof Error
        ? { cause: exception.message, name: exception.name }
        : {};

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
        details: devDetails,
      },
    });
  }
}

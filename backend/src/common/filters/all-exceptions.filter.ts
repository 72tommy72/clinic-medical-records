import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Error as MongooseError, mongo } from 'mongoose';
import { reportError } from '../../infrastructure/error-reporting/error-reporting';

export interface ErrorResponseBody {
  statusCode: number;
  error: string;
  message: string | string[];
  /** Structured data about the error, when a route documents it (for example conflicts). */
  details?: unknown;
  path: string;
  requestId?: string;
  timestamp: string;
}

interface MappedError {
  status: number;
  message: string | string[];
  details?: unknown;
}

/**
 * One error format for the whole API, and correct status codes for database errors
 * that would otherwise surface as 500:
 * - invalid ObjectId (CastError)      → 400
 * - schema validation (ValidationError) → 400
 * - duplicate key (E11000)             → 409
 * Unexpected errors are logged with their stack and returned as a generic 500.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request & { id?: string | number }>();

    const { status, message, details } = this.map(exception);
    if (status >= 500) {
      // Without the query string: it can carry a stream ticket.
      const path = request.url.split('?')[0];
      reportError(exception, {
        requestId: request.id !== undefined ? String(request.id) : undefined,
        path,
      });
      this.logger.error(
        { err: exception, path, requestId: request.id },
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const body: ErrorResponseBody = {
      statusCode: status,
      error: HttpStatus[status]
        ? HttpStatus[status]
            .split('_')
            .map((w) => w[0] + w.slice(1).toLowerCase())
            .join(' ')
        : 'Error',
      message,
      ...(details !== undefined ? { details } : {}),
      path: request.originalUrl ?? request.url,
      requestId: request.id !== undefined ? String(request.id) : undefined,
      timestamp: new Date().toISOString(),
    };
    response.status(status).json(body);
  }

  private map(exception: unknown): MappedError {
    if (exception instanceof HttpException) {
      const res = exception.getResponse();
      const message =
        typeof res === 'string'
          ? res
          : ((res as { message?: string | string[] }).message ??
            exception.message);
      const details =
        typeof res === 'object' && res !== null && 'details' in res
          ? res.details
          : undefined;
      return { status: exception.getStatus(), message, details };
    }
    if (exception instanceof MongooseError.CastError) {
      return {
        status: HttpStatus.BAD_REQUEST,
        message: `Invalid value for ${exception.path}`,
      };
    }
    if (exception instanceof MongooseError.ValidationError) {
      return {
        status: HttpStatus.BAD_REQUEST,
        message: Object.values(exception.errors).map((e) => e.message),
      };
    }
    if (
      exception instanceof mongo.MongoServerError &&
      exception.code === 11000
    ) {
      const fields = Object.keys(
        (exception.keyValue as Record<string, unknown>) ?? {},
      );
      return {
        status: HttpStatus.CONFLICT,
        message: fields.length
          ? `A record with this ${fields.join(', ')} already exists`
          : 'A record with the same unique value already exists',
      };
    }
    // Malformed JSON bodies (body-parser) carry a 4xx status.
    const maybe = exception as {
      status?: number;
      type?: string;
      message?: string;
    };
    if (
      typeof maybe?.status === 'number' &&
      maybe.status >= 400 &&
      maybe.status < 500
    ) {
      return {
        status: maybe.status,
        message:
          maybe.type === 'entity.parse.failed'
            ? 'Malformed JSON body'
            : 'Bad request',
      };
    }
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
    };
  }
}

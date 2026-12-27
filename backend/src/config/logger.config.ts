import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Params } from 'nestjs-pino';
import type { Env } from './env';

export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Structured JSON logs (pretty-printed in development) with a request id on every
 * line. The id is taken from X-Request-Id when the caller sends a sane one and is
 * echoed back in the response. Credentials and bodies are never logged.
 */
function prettyAvailable(): boolean {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false; // dev dependency: absent from production images
  }
}

export function buildLoggerOptions(config: ConfigService<Env, true>): Params {
  const env = config.get('NODE_ENV', { infer: true });
  return {
    pinoHttp: {
      level: config.get('LOG_LEVEL', { infer: true }),
      genReqId: (req: IncomingMessage, res: ServerResponse) => {
        const incoming = req.headers[REQUEST_ID_HEADER];
        const id =
          typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming)
            ? incoming
            : randomUUID();
        res.setHeader(REQUEST_ID_HEADER, id);
        return id;
      },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'res.headers["set-cookie"]',
        ],
        censor: '[redacted]',
      },
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          // Query strings can carry tokens (email confirmation links).
          url: req.url?.split('?')[0],
        }),
      },
      autoLogging: {
        ignore: (req: IncomingMessage) =>
          req.url?.startsWith('/api/health') ?? false,
      },
      customLogLevel: (
        _req: IncomingMessage,
        res: ServerResponse,
        err?: Error,
      ) =>
        err || res.statusCode >= 500
          ? 'error'
          : res.statusCode >= 400
            ? 'warn'
            : 'info',
      transport:
        env === 'development' && prettyAvailable()
          ? {
              target: 'pino-pretty',
              options: { singleLine: true, translateTime: 'SYS:HH:MM:ss' },
            }
          : undefined,
    },
  };
}

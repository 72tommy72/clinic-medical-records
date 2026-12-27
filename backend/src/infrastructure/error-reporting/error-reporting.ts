import * as Sentry from '@sentry/node';

/**
 * Optional error tracking (Sentry). Enabled only when SENTRY_DSN is set.
 * Nothing about the request or the patient leaves the server: no headers, bodies,
 * query strings, cookies, local variables or user data — only the stack trace,
 * route and request id.
 */
export function initErrorReporting(options: {
  dsn?: string;
  environment: string;
  release?: string;
}): boolean {
  if (!options.dsn) return false;
  Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    // Collect nothing beyond the stack trace: patient data must never leave the server.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) {
        event.request = {
          method: event.request.method,
          url: event.request.url?.split('?')[0],
        };
      }
      delete event.user;
      delete event.extra;
      return event;
    },
    beforeBreadcrumb: () => null,
  });
  return true;
}

export function reportError(
  error: unknown,
  context: { requestId?: string; path?: string },
): void {
  if (!Sentry.isInitialized()) return;
  Sentry.withScope((scope) => {
    if (context.requestId) scope.setTag('request_id', context.requestId);
    if (context.path) scope.setTag('path', context.path.split('?')[0]);
    Sentry.captureException(error);
  });
}

export function flushErrorReporting(timeoutMs = 2000): Promise<boolean> {
  return Sentry.isInitialized()
    ? Sentry.close(timeoutMs)
    : Promise.resolve(true);
}

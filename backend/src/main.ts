import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import type { Env } from './config/env';
import {
  flushErrorReporting,
  initErrorReporting,
} from './infrastructure/error-reporting/error-reporting';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    // Live queues (Server-Sent Events) never end on their own: close them on shutdown.
    forceCloseConnections: true,
  });
  app.useLogger(app.get(Logger));
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  if (
    initErrorReporting({
      dsn: config.get('SENTRY_DSN', { infer: true }),
      environment: config.get('NODE_ENV', { infer: true }),
      release: process.env.npm_package_version,
    })
  ) {
    app.get(Logger).log('Error reporting enabled (Sentry)');
  }

  configureApp(app);
  await app.listen(config.get('PORT', { infer: true }), '0.0.0.0');

  const shutdown = () => void flushErrorReporting();
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

void bootstrap();

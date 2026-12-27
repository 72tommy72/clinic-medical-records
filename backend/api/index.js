/**
 * Serverless entry point: the Nest application mounted on a single Vercel function.
 *
 * `npm run build` compiles the app to dist/ first, so this file only wires the compiled
 * module into a request handler and reuses the same instance across warm invocations
 * (the MongoDB connection is created once, on the first request).
 */
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { configureApp } = require('../dist/app.setup');

let handler;

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  configureApp(app);
  await app.init();
  handler = app.getHttpAdapter().getInstance();
  return handler;
}

module.exports = async (req, res) => {
  if (!handler) {
    await bootstrap();
  }
  return handler(req, res);
};

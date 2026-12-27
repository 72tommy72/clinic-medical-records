import { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

/** Boots the application container without HTTP and without the reminder cron. */
export async function createCliContext(): Promise<INestApplicationContext> {
  process.env.REMINDERS_ENABLED = 'false';
  const { AppModule } = await import('../app.module');
  return NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
}

export function argValue(name: string): string | undefined {
  const flag = `--${name}`;
  const index = process.argv.indexOf(flag);
  if (index !== -1) return process.argv[index + 1];
  const inline = process.argv.find((a) => a.startsWith(`${flag}=`));
  return inline?.slice(flag.length + 1);
}

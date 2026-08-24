import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import { AppModule } from './app.module';
import { AUTH } from './auth/auth.module';
import type { Auth } from './auth/auth';

async function bootstrap(): Promise<void> {
  // Body parser is disabled globally: Better Auth must consume the raw request
  // body on its routes. JSON parsing is re-enabled below for everything else.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });

  const config = app.get(ConfigService);
  app.enableCors({ origin: config.getOrThrow<string>('WEB_URL'), credentials: true });
  app.enableShutdownHooks();
  app.setGlobalPrefix('api');

  const auth = app.get<Auth>(AUTH);
  const express = app.getHttpAdapter().getInstance();
  express.all('/api/auth/{*splat}', toNodeHandler(auth));
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });

  const port = config.getOrThrow<number>('API_PORT');
  await app.listen(port);
}

void bootstrap();

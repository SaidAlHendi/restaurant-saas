import './instrument';
import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';

import { AppModule } from './app.module';
import { loadEnv } from './config/env';
import { SocketIoRedisIoAdapter } from './core/realtime/socket-io-redis.adapter';
import { startWorkerContext } from './worker.bootstrap';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create(AppModule, { rawBody: true, bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: env.CORS_ORIGINS?.split(',').map((s) => s.trim()) ?? env.NODE_ENV !== 'production',
    credentials: true,
    // The order-status page polls cross-origin with If-None-Match: let it read the ETag and
    // reuse the preflight instead of sending one before every poll.
    exposedHeaders: ['ETag'],
    maxAge: 600,
  });
  app.enableShutdownHooks();

  const redisAdapter = new SocketIoRedisIoAdapter(app);
  redisAdapter.connectToRedis();
  app.useWebSocketAdapter(redisAdapter);

  if (env.APP_ROLE === 'worker' || env.APP_ROLE === 'all') {
    await startWorkerContext();
  }

  await app.listen(env.PORT);
}

void bootstrap();

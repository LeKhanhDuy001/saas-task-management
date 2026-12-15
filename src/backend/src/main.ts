import 'dotenv/config';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import { WebhookWorkerSchedulerService } from './webhooks/workers/webhook-worker-scheduler.service.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true, });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new HttpExceptionFilter());

  const allowedOrigins = process.env.CORS_ORIGINS?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins?.length ? allowedOrigins : false,
  });

  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('SaaS Task Management API')
      .setDescription(
        'API documentation for SaaS Task Management System',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(
      app,
      config,
    );

    SwaggerModule.setup('swagger', app, document);
  }

  await app.listen(
    Number(process.env.PORT ?? 3000),
    '0.0.0.0',
  );

  const scheduler = app.get(
    WebhookWorkerSchedulerService,
  );

  const shutdownLogger = new Logger('Bootstrap');

  let shuttingDown = false;

  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;

    shuttingDown = true;

    try {
      await scheduler.stop();
      await app.close();
    } catch {
      shutdownLogger.error('Graceful shutdown failed');
      process.exitCode = 1;
    }
  };

  try {
    scheduler.start();
  } catch (error) {
    await app.close();
    throw error;
  }

  process.once('SIGINT', () => {
    void shutdown();
  });

  process.once('SIGTERM', () => {
    void shutdown();
  });
}

await bootstrap();
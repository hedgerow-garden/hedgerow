import 'reflect-metadata';
import { Logger, StandardSchemaSerializerInterceptor } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { json } from 'express';
import { assertBootEnv } from './boot-env';
import { logLevels, requestLog } from './common/request-log';
import { mountApiDocs } from './api-docs';
import { schemaValidationPipe } from './common/schema-validation';

assertBootEnv();

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: logLevels(process.env['LOG_LEVEL']?.trim() || undefined),
    // Set below: the default 100 kB refused a planting's photo past about 75 kB.
    bodyParser: false,
  });
  // Docker stops the API with SIGTERM: finish open requests and close the
  // database pool rather than be killed after the grace period.
  app.enableShutdownHooks();
  app.setGlobalPrefix('api');
  // Names the framework to anyone probing for its known weaknesses; nothing needs it.
  app.disable('x-powered-by');
  app.use(requestLog());
  // A version 1 backup file holds its photos inside it, so it may be large;
  // any other JSON body holds at most a planting's photo (400k characters).
  // The first parser to read a body wins, so the restore's comes first. A
  // backup archive (tar) is not JSON: the restore reads it as a stream.
  app.use('/api/gardens/restore', json({ limit: '200mb' }));
  app.use(json({ limit: '1mb' }));
  app.use(cookieParser());
  app.enableCors({
    origin: process.env['CORS_ORIGIN'] ?? 'http://localhost:4200',
    credentials: true,
  });
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(schemaValidationPipe());
  // A route's `@Returns(schema)` answer is parsed by it before it leaves.
  app.useGlobalInterceptors(new StandardSchemaSerializerInterceptor(app.get(Reflector)));
  // Off unless asked for, so an API started without settings does not
  // advertise its routes (#515). `nx serve api` and the e2e stack ask.
  if (process.env['API_DOCS'] === 'true') mountApiDocs(app);
  const port = Number(process.env['PORT'] ?? 3000);
  // Every interface unless set: the hedgerow-app image sets 127.0.0.1, so only
  // its own nginx can reach the API (docs/deploy.md, ADR 0064).
  const host = process.env['API_LISTEN_HOST'] || undefined;
  // Node drops a request whose body takes longer than 5 minutes; a restore's
  // archive, years of photos over a home connection, may take far longer.
  // Headers still have to arrive within Node's 60 seconds.
  app.getHttpServer().requestTimeout = 60 * 60 * 1000;
  await (host ? app.listen(port, host) : app.listen(port));
  new Logger('Bootstrap').log(`API listening on http://${host ?? 'localhost'}:${port}/api`);
}

void bootstrap();

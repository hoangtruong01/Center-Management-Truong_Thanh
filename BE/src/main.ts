import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const isProd = process.env.NODE_ENV === 'production';

  const frontendOrigins = (process.env.FRONTEND_URL || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (isProd && frontendOrigins.length === 0) {
    throw new Error('FRONTEND_URL is required in production');
  }

  const trustProxyEnv = process.env.TRUST_PROXY;
  let trustProxy: boolean | number | string = isProd ? 1 : false;
  if (typeof trustProxyEnv === 'string' && trustProxyEnv.trim().length > 0) {
    const normalized = trustProxyEnv.trim().toLowerCase();
    if (normalized === 'true') {
      trustProxy = true;
    } else if (normalized === 'false') {
      trustProxy = false;
    } else {
      const asNumber = Number(trustProxyEnv);
      trustProxy = Number.isNaN(asNumber) ? trustProxyEnv : asNumber;
    }
  }

  const server = app.getHttpAdapter().getInstance();
  server.set('trust proxy', trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  app.enableCors({
    origin: isProd
      ? frontendOrigins
      : frontendOrigins.length > 0
        ? frontendOrigins
        : true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'], // FIN-03
    // Cho web đọc tên file gốc khi tải bài nộp / file Excel.
    exposedHeaders: ['Content-Disposition'],
    credentials: false,
    maxAge: 86_400,
  });

  // Không phục vụ công khai thư mục uploads: file tài liệu chỉ tải qua
  // GET /documents/:id/file (có kiểm quyền). Trước đây ai biết tên file cũng tải được.

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const enableSwagger = !isProd || process.env.ENABLE_SWAGGER === 'true';

  if (enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Truong Thanh API')
      .setDescription('API documentation')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, swaggerDocument, {
      swaggerOptions: { persistAuthorization: true },
    });

    server.get('/', (_req, res) => res.redirect('/api/docs'));
  } else {
    server.get('/', (_req, res) => res.status(200).json({ status: 'ok' }));
  }

  const port = Number(process.env.PORT) || 3000;
  await app.listen(port, '0.0.0.0'); // Listen on all network interfaces
  const logger = new Logger('Bootstrap');
  if (enableSwagger) {
    logger.log(`Swagger UI: http://localhost:${port}/api/docs`);
    logger.log(`OpenAPI JSON: http://localhost:${port}/api-json`);
  }
  logger.log(`Root: http://localhost:${port}/`);
}
bootstrap();

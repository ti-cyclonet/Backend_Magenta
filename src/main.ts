import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // En producción el CORS lo responde nginx (/etc/nginx/conf.d/cyclonet.conf en el servidor).
  if (process.env.DISABLE_CORS !== 'true') {
    app.enableCors({
      origin: [
        'http://localhost:4200', // Frontend_Magenta (ng serve)
        'https://magenta.cyclonet.com.co',
      ],
      credentials: true,
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
      allowedHeaders: ['Content-Type', 'Authorization'],
    });
  }

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('MAGENTA API')
      .setDescription('Maintenance General Tasks: gestión de mantenimiento para técnicos')
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  }

  const port = process.env.PORT || 4300;
  await app.listen(port);
  console.log(`MAGENTA Backend en http://localhost:${port} (docs: /docs, health: /api/health)`);
}

bootstrap();

import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module.js";

export async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter());
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle("Tower API").setVersion("0.0.0").build(),
  );
  SwaggerModule.setup("docs", app, document);
  return app;
}

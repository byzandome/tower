import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import {
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";
import { RequirePermission } from "../access/require-permission.ts";
import { NewsService } from "./news.service.ts";

class NewsDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(20_000)
  body!: string;

  @ApiProperty({
    required: false,
    nullable: true,
    format: "uuid",
    description: "Leave out for every building of the organization",
  })
  @IsOptional()
  @ValidateIf((o: NewsDto) => o.buildingId !== null)
  @IsUUID()
  buildingId?: string | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  pinned?: boolean;
}

const ORG = "organizations/:organizationId/news";

@Controller()
export class NewsController {
  constructor(private readonly news: NewsService) {}

  @Post(ORG)
  @RequirePermission("content.manage")
  create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: NewsDto,
    @Session() session: UserSession,
  ) {
    return this.news.create({ organizationId, actorId: session.user.id }, body);
  }

  @Get(ORG)
  @RequirePermission("content.manage")
  list(@Param("organizationId", ParseUUIDPipe) organizationId: string) {
    return this.news.list(organizationId);
  }

  @Get(`${ORG}/:postId`)
  @RequirePermission("content.manage")
  get(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("postId", ParseUUIDPipe) postId: string,
  ) {
    return this.news.get({ organizationId }, postId);
  }

  @Put(`${ORG}/:postId`)
  @RequirePermission("content.manage")
  update(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("postId", ParseUUIDPipe) postId: string,
    @Body() body: NewsDto,
    @Session() session: UserSession,
  ) {
    return this.news.update({ organizationId, actorId: session.user.id }, postId, body);
  }

  @Post(`${ORG}/:postId/publish`)
  @HttpCode(200)
  @RequirePermission("content.manage")
  publish(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("postId", ParseUUIDPipe) postId: string,
    @Session() session: UserSession,
  ) {
    return this.news.publish({ organizationId, actorId: session.user.id }, postId);
  }

  @Post(`${ORG}/:postId/archive`)
  @HttpCode(200)
  @RequirePermission("content.manage")
  archive(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("postId", ParseUUIDPipe) postId: string,
    @Session() session: UserSession,
  ) {
    return this.news.archive({ organizationId, actorId: session.user.id }, postId);
  }

  @Get("me/news")
  mine(@Session() session: UserSession) {
    return this.news.forPerson(session.user.id);
  }
}

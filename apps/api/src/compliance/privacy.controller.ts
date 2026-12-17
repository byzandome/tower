import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { IsInt, IsString, Min, MaxLength, MinLength } from "class-validator";
import { RequirePermission } from "../access/require-permission.ts";
import { PrivacyService } from "./privacy.service.ts";

class PublishNoticeDto {
  @ApiProperty({ description: "The full text of the notice (Markdown)." })
  @IsString()
  @MinLength(1)
  @MaxLength(100_000)
  content!: string;
}

class AcceptNoticeDto {
  @ApiProperty({ minimum: 1, description: "The version being accepted; must be the current one." })
  @IsInt()
  @Min(1)
  version!: number;
}

@Controller()
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Post("organizations/:organizationId/privacy-notices")
  @RequirePermission("privacy.manage")
  publish(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: PublishNoticeDto,
    @Session() session: UserSession,
  ) {
    return this.privacy.publish(organizationId, session.user.id, body.content);
  }

  @Get("organizations/:organizationId/privacy-notices")
  @RequirePermission("privacy.manage")
  list(@Param("organizationId", ParseUUIDPipe) organizationId: string) {
    return this.privacy.list(organizationId);
  }

  /** For staff and Members of the Organization: the notice in force and whether they accepted it. */
  @Get("organizations/:organizationId/privacy-notice")
  current(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Session() session: UserSession,
  ) {
    return this.privacy.current(organizationId, session.user.id);
  }

  @Post("organizations/:organizationId/privacy-notice/accept")
  @HttpCode(204)
  async accept(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: AcceptNoticeDto,
    @Session() session: UserSession,
  ) {
    await this.privacy.accept(organizationId, session.user.id, body.version);
  }

  /** What the signed-in Person still has to accept, across their Organizations. */
  @Get("me/pending-consents")
  pending(@Session() session: UserSession) {
    return this.privacy.pending(session.user.id);
  }
}

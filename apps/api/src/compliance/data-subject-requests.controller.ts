import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { IsEnum, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { RequirePermission } from "../access/require-permission.ts";
import {
  DATA_SUBJECT_REQUEST_STATUSES,
  DATA_SUBJECT_REQUEST_TYPES,
  type DataSubjectRequestStatus,
  type DataSubjectRequestType,
} from "../db/schema/index.ts";
import { DataSubjectRequestsService } from "./data-subject-requests.service.ts";

class FileRequestDto {
  @ApiProperty({ enum: DATA_SUBJECT_REQUEST_TYPES })
  @IsEnum(DATA_SUBJECT_REQUEST_TYPES)
  type!: DataSubjectRequestType;

  @ApiProperty({ required: false, description: "Required for correction and objection." })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  details?: string;
}

class CompleteDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

class RejectDto {
  @ApiProperty({ description: "Why the request is refused; shown to the person." })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  note!: string;
}

class ListQuery {
  @ApiProperty({ enum: DATA_SUBJECT_REQUEST_STATUSES, required: false })
  @IsOptional()
  @IsEnum(DATA_SUBJECT_REQUEST_STATUSES)
  status?: DataSubjectRequestStatus;
}

@Controller()
export class DataSubjectRequestsController {
  constructor(private readonly requests: DataSubjectRequestsService) {}

  @Post("organizations/:organizationId/data-subject-requests")
  file(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: FileRequestDto,
    @Session() session: UserSession,
  ) {
    return this.requests.file(organizationId, session.user.id, body);
  }

  @Get("me/data-subject-requests")
  mine(@Session() session: UserSession) {
    return this.requests.mine(session.user.id);
  }

  @Get("organizations/:organizationId/data-subject-requests")
  @RequirePermission("privacy.requests")
  list(@Param("organizationId", ParseUUIDPipe) organizationId: string, @Query() query: ListQuery) {
    return this.requests.list(organizationId, query.status);
  }

  @Get("organizations/:organizationId/data-subject-requests/:requestId/export")
  @RequirePermission("privacy.requests")
  export(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
    @Session() session: UserSession,
  ) {
    return this.requests.export(organizationId, session.user.id, requestId);
  }

  @Post("organizations/:organizationId/data-subject-requests/:requestId/complete")
  @HttpCode(200)
  @RequirePermission("privacy.requests")
  complete(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
    @Body() body: CompleteDto,
    @Session() session: UserSession,
  ) {
    return this.requests.complete(organizationId, session.user.id, requestId, body.note);
  }

  @Post("organizations/:organizationId/data-subject-requests/:requestId/reject")
  @HttpCode(204)
  @RequirePermission("privacy.requests")
  async reject(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
    @Body() body: RejectDto,
    @Session() session: UserSession,
  ) {
    await this.requests.reject(organizationId, session.user.id, requestId, body.note);
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { AllowAnonymous, Session, type UserSession } from "@thallesp/nestjs-better-auth";
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";
import { ACCESS_REQUEST_STATUSES, type AccessRequestStatus } from "../db/schema/index.ts";
import { AccessRequestsService } from "./access-requests.service.ts";
import { RateLimit, RateLimitGuard } from "../rate-limit/rate-limit.guard.ts";
import { RequirePermission } from "./require-permission.ts";

class SubmitAccessRequestDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  buildingId!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ format: "email" })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  message?: string;
}

class ApproveDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  clientAccountId!: string;
}

class ListQuery {
  @ApiProperty({ enum: ACCESS_REQUEST_STATUSES, required: false })
  @IsOptional()
  @IsEnum(ACCESS_REQUEST_STATUSES)
  status?: AccessRequestStatus;
}

@Controller()
export class AccessRequestsController {
  constructor(private readonly requests: AccessRequestsService) {}

  /** Open to anyone: the answer is the same whether or not the Building exists. */
  @Post("access-requests")
  @AllowAnonymous()
  @UseGuards(RateLimitGuard)
  // Per address, and per email so one inbox cannot be flooded from many addresses.
  @RateLimit(
    { name: "access-requests", limit: 10, windowSeconds: 3600 },
    { name: "access-requests", limit: 3, windowSeconds: 86_400, bodyKey: "email" },
  )
  @HttpCode(202)
  async submit(@Body() body: SubmitAccessRequestDto) {
    await this.requests.submit(body);
  }

  @Get("organizations/:organizationId/access-requests")
  @RequirePermission("access_requests.view")
  list(@Param("organizationId", ParseUUIDPipe) organizationId: string, @Query() query: ListQuery) {
    return this.requests.list(organizationId, query.status);
  }

  @Post("organizations/:organizationId/access-requests/:requestId/approve")
  @HttpCode(204)
  @RequirePermission("access_requests.review")
  async approve(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
    @Body() body: ApproveDto,
    @Session() session: UserSession,
  ) {
    await this.requests.approve(
      { organizationId, actorId: session.user.id },
      requestId,
      body.clientAccountId,
    );
  }

  @Post("organizations/:organizationId/access-requests/:requestId/reject")
  @HttpCode(204)
  @RequirePermission("access_requests.review")
  async reject(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
    @Session() session: UserSession,
  ) {
    await this.requests.reject({ organizationId, actorId: session.user.id }, requestId);
  }
}

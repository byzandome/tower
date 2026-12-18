import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";
import { RequirePermission } from "../access/require-permission.ts";
import { CreditsService } from "./credits.service.ts";

const LIMIT = 1_000_000;

class AdjustmentDto {
  @ApiProperty({ description: "Positive adds Credits, negative removes them" })
  @IsInt()
  @Min(-LIMIT)
  @Max(LIMIT)
  amount!: number;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  note!: string;
}

class RechargeDto {
  @ApiProperty({ minimum: 0, description: "Credits added every month. 0 turns it off" })
  @IsInt()
  @Min(0)
  @Max(LIMIT)
  monthlyCredits!: number;
}

class AllocationDto {
  @ApiProperty({ type: Number, nullable: true, description: "Credits per month. Null removes it" })
  @ValidateIf((o: AllocationDto) => o.monthlyLimit !== null)
  @IsInt()
  @Min(0)
  @Max(LIMIT)
  monthlyLimit!: number | null;
}

class CreditRequestDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(LIMIT)
  amount!: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

class PageQuery {
  @ApiProperty({ required: false, minimum: 1, maximum: 200, default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiProperty({ required: false, description: "createdAt of the last entry of the previous page" })
  @IsOptional()
  @IsISO8601({ strict: true })
  before?: string;
}

class StatusQuery {
  @ApiProperty({ required: false, enum: ["pending", "approved", "rejected"] })
  @IsOptional()
  @IsIn(["pending", "approved", "rejected"])
  status?: "pending" | "approved" | "rejected";
}

const BASE = "organizations/:organizationId/client-accounts/:clientAccountId/wallet";

@Controller(BASE)
export class CreditsController {
  constructor(private readonly credits: CreditsService) {}

  @Get()
  wallet(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Session() session: UserSession,
  ) {
    return this.credits.wallet(organizationId, clientAccountId, session.user.id);
  }

  @Get("entries")
  entries(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Query() query: PageQuery,
    @Session() session: UserSession,
  ) {
    return this.credits.entries(organizationId, clientAccountId, session.user.id, {
      limit: query.limit ?? 50,
      before: query.before ? new Date(query.before) : undefined,
    });
  }

  @Post("adjustments")
  @RequirePermission("credits.manage")
  adjust(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Body() body: AdjustmentDto,
    @Session() session: UserSession,
  ) {
    return this.credits.adjust(organizationId, clientAccountId, session.user.id, body);
  }

  @Put("recharge")
  @RequirePermission("credits.manage")
  setRecharge(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Body() body: RechargeDto,
    @Session() session: UserSession,
  ) {
    return this.credits.setRecharge(
      organizationId,
      clientAccountId,
      session.user.id,
      body.monthlyCredits,
    );
  }

  @Get("allocations")
  allocations(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Session() session: UserSession,
  ) {
    return this.credits.listAllocations(organizationId, clientAccountId, session.user.id);
  }

  @Put("allocations/:personId")
  setAllocation(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Param("personId", ParseUUIDPipe) personId: string,
    @Body() body: AllocationDto,
    @Session() session: UserSession,
  ) {
    return this.credits.setAllocation(
      organizationId,
      clientAccountId,
      session.user.id,
      personId,
      body.monthlyLimit,
    );
  }

  @Post("credit-requests")
  request(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Body() body: CreditRequestDto,
    @Session() session: UserSession,
  ) {
    return this.credits.requestCredits(organizationId, clientAccountId, session.user.id, body);
  }

  @Get("credit-requests")
  requests(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Query() query: StatusQuery,
    @Session() session: UserSession,
  ) {
    return this.credits.listRequests(
      organizationId,
      clientAccountId,
      session.user.id,
      query.status,
    );
  }

  @Post("credit-requests/:requestId/approve")
  @HttpCode(200)
  approve(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
    @Session() session: UserSession,
  ) {
    return this.credits.decide(
      organizationId,
      clientAccountId,
      session.user.id,
      requestId,
      "approved",
    );
  }

  @Post("credit-requests/:requestId/reject")
  @HttpCode(200)
  reject(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
    @Session() session: UserSession,
  ) {
    return this.credits.decide(
      organizationId,
      clientAccountId,
      session.user.id,
      requestId,
      "rejected",
    );
  }
}

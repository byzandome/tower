import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { IsBoolean, IsInt, IsOptional, Max, Min, ValidateIf } from "class-validator";
import { RequirePermission } from "../access/require-permission.ts";
import { RetentionService } from "./retention.service.ts";

class PolicyDto {
  @ApiProperty({ minimum: 30, maximum: 3650, description: "Days an inbox notification is kept" })
  @IsInt()
  @Min(30)
  @Max(3650)
  notificationsDays!: number;

  @ApiProperty({ minimum: 30, maximum: 3650, description: "Days a decided access request is kept" })
  @IsInt()
  @Min(30)
  @Max(3650)
  accessRequestsDays!: number;

  @ApiProperty({
    minimum: 7,
    maximum: 3650,
    description: "Days an used or expired invitation is kept",
  })
  @IsInt()
  @Min(7)
  @Max(3650)
  invitationsDays!: number;

  @ApiProperty({
    minimum: 30,
    maximum: 3650,
    description: "Days the log of sent messages is kept (kind and data, never the text)",
  })
  @IsInt()
  @Min(30)
  @Max(3650)
  messagesDays!: number;

  @ApiProperty({
    minimum: 6,
    maximum: 120,
    description:
      "Months before the plate, notes and other details of a reservation or request are erased",
  })
  @IsInt()
  @Min(6)
  @Max(120)
  bookingDetailsMonths!: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 12,
    maximum: 120,
    description: "Months an audit record is kept. Null keeps them forever; never less than 12",
  })
  @ValidateIf((o: PolicyDto) => o.auditMonths !== null)
  @IsInt()
  @Min(12)
  @Max(120)
  auditMonths!: number | null;
}

class RunDto {
  @ApiProperty({ required: false, default: true, description: "Only count what would be erased" })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

@Controller("organizations/:organizationId/retention")
export class RetentionController {
  constructor(private readonly retention: RetentionService) {}

  @Get("policy")
  @RequirePermission("privacy.manage")
  policy(@Param("organizationId", ParseUUIDPipe) organizationId: string) {
    return this.retention.policy(organizationId);
  }

  @Put("policy")
  @RequirePermission("privacy.manage")
  setPolicy(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: PolicyDto,
    @Session() session: UserSession,
  ) {
    return this.retention.setPolicy(organizationId, session.user.id, body);
  }

  /** Runs the purge now. A dry run, the default, only reports what it would erase. */
  @Post("run")
  @HttpCode(200)
  @RequirePermission("privacy.manage")
  run(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: RunDto,
    @Session() session: UserSession,
  ) {
    return this.retention.run(
      organizationId,
      { kind: "person", personId: session.user.id },
      { dryRun: body.dryRun ?? true },
    );
  }
}

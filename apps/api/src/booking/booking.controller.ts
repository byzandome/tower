import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import {
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from "class-validator";
import { RequirePermission } from "../access/require-permission.ts";
import { BookingService } from "./booking.service.ts";

class BookDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  resourceId!: string;

  @ApiProperty({ format: "uuid", description: "The Client Account that pays for the reservation" })
  @IsUUID()
  clientAccountId!: string;

  @ApiProperty({ example: "2026-12-21T15:00:00Z" })
  @IsISO8601({ strict: true })
  startsAt!: string;

  @ApiProperty({ example: "2026-12-21T16:00:00Z" })
  @IsISO8601({ strict: true })
  endsAt!: string;

  @ApiProperty({ required: false, minimum: 1, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10_000)
  seats?: number;

  @ApiProperty({ required: false, description: "Values for the service's custom fields, by key" })
  @IsOptional()
  @IsObject()
  fields?: Record<string, unknown>;
}

class RangeQuery {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @ApiProperty({ required: false, format: "uuid" })
  @IsOptional()
  @IsUUID()
  serviceId?: string;
}

class BusyQuery {
  @ApiProperty()
  @IsISO8601({ strict: true })
  from!: string;

  @ApiProperty()
  @IsISO8601({ strict: true })
  to!: string;
}

class ValidatePassDto {
  @ApiProperty()
  @IsString()
  code!: string;
}

@Controller()
export class BookingController {
  constructor(private readonly booking: BookingService) {}

  @Post("organizations/:organizationId/reservations")
  book(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: BookDto,
    @Session() session: UserSession,
  ) {
    return this.booking.book(organizationId, session.user.id, {
      resourceId: body.resourceId,
      clientAccountId: body.clientAccountId,
      startsAt: new Date(body.startsAt),
      endsAt: new Date(body.endsAt),
      seats: body.seats ?? 1,
      fields: body.fields ?? {},
    });
  }

  @Get("me/reservations")
  mine(@Session() session: UserSession) {
    return this.booking.mine(session.user.id);
  }

  @Get("organizations/:organizationId/reservations")
  @RequirePermission("reservations.view")
  list(@Param("organizationId", ParseUUIDPipe) organizationId: string, @Query() query: RangeQuery) {
    return this.booking.list(organizationId, {
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      serviceId: query.serviceId,
    });
  }

  @Get("organizations/:organizationId/resources/:resourceId/busy")
  busy(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("resourceId", ParseUUIDPipe) resourceId: string,
    @Query() query: BusyQuery,
    @Session() session: UserSession,
  ) {
    return this.booking.busy(
      organizationId,
      session.user.id,
      resourceId,
      new Date(query.from),
      new Date(query.to),
    );
  }

  @Post("organizations/:organizationId/reservations/:reservationId/cancel")
  @HttpCode(200)
  cancel(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("reservationId", ParseUUIDPipe) reservationId: string,
    @Session() session: UserSession,
  ) {
    return this.booking.cancel(organizationId, session.user.id, reservationId);
  }

  @Get("organizations/:organizationId/reservations/:reservationId/access-pass")
  accessPass(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("reservationId", ParseUUIDPipe) reservationId: string,
    @Session() session: UserSession,
  ) {
    return this.booking.issuePass(organizationId, session.user.id, reservationId);
  }

  /** Reception scans the Member's QR. */
  @Post("organizations/:organizationId/access-passes/validate")
  @HttpCode(200)
  @RequirePermission("reservations.validate")
  validate(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: ValidatePassDto,
    @Session() session: UserSession,
  ) {
    return this.booking.validatePass(organizationId, session.user.id, body.code);
  }
}

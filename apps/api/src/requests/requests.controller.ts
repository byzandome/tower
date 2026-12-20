import {
  Body,
  Controller,
  Get,
  HttpCode,
  type MessageEvent,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Sse,
} from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { filter, interval, map, merge, type Observable } from "rxjs";
import { RequirePermission } from "../access/require-permission.ts";
import { RequestEvents } from "./request-events.ts";
import { RequestsService } from "./requests.service.ts";

class ItemDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  catalogItemId!: string;

  @ApiProperty({ minimum: 1, maximum: 100 })
  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;
}

class CreateRequestDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  serviceId!: string;

  @ApiProperty({ format: "uuid", description: "The Client Account that pays" })
  @IsUUID()
  clientAccountId!: string;

  @ApiProperty({ type: [ItemDto], required: false })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ItemDto)
  items?: ItemDto[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiProperty({ required: false, description: "Values for the service's custom fields, by key" })
  @IsOptional()
  @IsObject()
  fields?: Record<string, unknown>;
}

class StatesDto {
  @ApiProperty({ type: [String], description: "In order: the first is where requests start" })
  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  names!: string[];
}

class TeamDto {
  @ApiProperty({ type: [String], format: "uuid" })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  personIds!: string[];
}

class ListQuery {
  @ApiProperty({ required: false, format: "uuid" })
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @ApiProperty({ required: false, enum: ["open", "delivered", "cancelled"] })
  @IsOptional()
  @IsIn(["open", "delivered", "cancelled"])
  status?: "open" | "delivered" | "cancelled";

  @ApiProperty({ required: false })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;
}

const ORG = "organizations/:organizationId";

@Controller()
export class RequestsController {
  constructor(
    private readonly requests: RequestsService,
    private readonly events: RequestEvents,
  ) {}

  @Get(`${ORG}/services/:serviceId/request-states`)
  @RequirePermission("requests.view")
  states(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
  ) {
    return this.requests.states(organizationId, serviceId);
  }

  @Put(`${ORG}/services/:serviceId/request-states`)
  @RequirePermission("requests.manage")
  setStates(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Body() body: StatesDto,
    @Session() session: UserSession,
  ) {
    return this.requests.setStates(organizationId, session.user.id, serviceId, body.names);
  }

  @Get(`${ORG}/services/:serviceId/team`)
  @RequirePermission("requests.view")
  team(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
  ) {
    return this.requests.team(organizationId, serviceId);
  }

  @Put(`${ORG}/services/:serviceId/team`)
  @RequirePermission("requests.manage")
  setTeam(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Body() body: TeamDto,
    @Session() session: UserSession,
  ) {
    return this.requests.setTeam(organizationId, session.user.id, serviceId, body.personIds);
  }

  @Post(`${ORG}/requests`)
  create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: CreateRequestDto,
    @Session() session: UserSession,
  ) {
    return this.requests.create(organizationId, session.user.id, {
      serviceId: body.serviceId,
      clientAccountId: body.clientAccountId,
      items: body.items ?? [],
      note: body.note,
      fields: body.fields ?? {},
    });
  }

  @Get("me/requests")
  mine(@Session() session: UserSession) {
    return this.requests.mine(session.user.id);
  }

  @Get(`${ORG}/requests`)
  @RequirePermission("requests.view")
  list(@Param("organizationId", ParseUUIDPipe) organizationId: string, @Query() query: ListQuery) {
    return this.requests.list(organizationId, {
      serviceId: query.serviceId,
      status: query.status,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
    });
  }

  @Get(`${ORG}/requests/:requestId`)
  get(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
    @Session() session: UserSession,
  ) {
    return this.requests.getFor(organizationId, session.user.id, requestId);
  }

  @Post(`${ORG}/requests/:requestId/cancel`)
  @HttpCode(200)
  cancel(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
    @Session() session: UserSession,
  ) {
    return this.requests.cancel(organizationId, session.user.id, requestId);
  }

  @Post(`${ORG}/requests/:requestId/advance`)
  @HttpCode(200)
  advance(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("requestId", ParseUUIDPipe) requestId: string,
    @Session() session: UserSession,
  ) {
    return this.requests.advance(organizationId, session.user.id, requestId);
  }

  @Get(`${ORG}/services/:serviceId/queue`)
  queue(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Session() session: UserSession,
  ) {
    return this.requests.queue(organizationId, session.user.id, serviceId);
  }

  /** Server-sent events: one per change to a Request of the Service, plus a ping to keep it open. */
  @Sse(`${ORG}/services/:serviceId/queue/stream`)
  async stream(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Session() session: UserSession,
  ): Promise<Observable<MessageEvent>> {
    await this.requests.assertCanWatch(organizationId, session.user.id, serviceId);
    const changes = this.events.all().pipe(
      filter((e) => e.organizationId === organizationId && e.serviceId === serviceId),
      map((e): MessageEvent => ({ type: e.type, data: e })),
    );
    const ping = interval(25_000).pipe(map((): MessageEvent => ({ type: "ping", data: {} })));
    return merge(changes, ping);
  }
}

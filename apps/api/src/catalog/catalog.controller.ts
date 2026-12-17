import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { RequirePermission } from "../access/require-permission.ts";
import { CUSTOM_FIELD_TYPES, type CustomFieldType } from "../db/schema/index.ts";
import { CatalogService } from "./catalog.service.ts";

class BookingRulesDto {
  @ApiProperty({ description: "Length of one slot" })
  @IsInt()
  @Min(5)
  @Max(1440)
  slotMinutes!: number;

  @ApiProperty({ description: "Credits charged per slot" })
  @IsInt()
  @Min(0)
  @Max(100_000)
  creditsPerSlot!: number;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(1000)
  minSlots!: number;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(1000)
  maxSlots!: number;

  @ApiProperty({ description: "How far ahead a reservation may start, in days" })
  @IsInt()
  @Min(0)
  @Max(730)
  advanceDays!: number;

  @ApiProperty({ description: "Closest to now a reservation may start, in minutes" })
  @IsInt()
  @Min(0)
  @Max(100_000)
  leadMinutes!: number;

  @ApiProperty({ description: "Free time kept after each reservation of a resource" })
  @IsInt()
  @Min(0)
  @Max(1440)
  bufferMinutes!: number;
}

class ServiceDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty()
  @IsBoolean()
  reservable!: boolean;

  @ApiProperty()
  @IsBoolean()
  requestable!: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiProperty({ type: BookingRulesDto, required: false, description: "Required when reservable" })
  @IsOptional()
  @ValidateNested()
  @Type(() => BookingRulesDto)
  booking?: BookingRulesDto;
}

class CreateServiceDto extends ServiceDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  buildingId!: string;
}

class ResourceDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ minimum: 1, description: "1 is exclusive; more is shared seats" })
  @IsInt()
  @Min(1)
  @Max(10_000)
  capacity!: number;
}

class UpdateResourceDto extends ResourceDto {
  @ApiProperty()
  @IsBoolean()
  active!: boolean;
}

class ItemDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(100_000)
  priceCredits!: number;

  @ApiProperty({ required: false, nullable: true, description: "Omit or null for unlimited stock" })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(100_000)
  dailyStock?: number | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

class TierDto {
  @ApiProperty({ description: "Cancel at least this many hours ahead…" })
  @IsInt()
  @Min(0)
  @Max(8760)
  hoursBefore!: number;

  @ApiProperty({ description: "…to get this percentage of the credits back" })
  @IsInt()
  @Min(0)
  @Max(100)
  refundPercent!: number;
}

class CancellationPolicyDto {
  @ApiProperty({ type: [TierDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => TierDto)
  tiers!: TierDto[];
}

class CustomFieldDto {
  @ApiProperty({ example: "licence_plate" })
  @Matches(/^[a-z][a-z0-9_]{0,39}$/)
  key!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  label!: string;

  @ApiProperty({ enum: CUSTOM_FIELD_TYPES })
  @IsEnum(CUSTOM_FIELD_TYPES)
  type!: CustomFieldType;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @ApiProperty({ type: [String], required: false })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  options?: string[];
}

class CustomFieldsDto {
  @ApiProperty({ type: [CustomFieldDto] })
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => CustomFieldDto)
  fields!: CustomFieldDto[];
}

class ListQuery {
  @ApiProperty({ format: "uuid", required: false })
  @IsOptional()
  @IsUUID()
  buildingId?: string;
}

@Controller("organizations/:organizationId/services")
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Post()
  @RequirePermission("catalog.manage")
  create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: CreateServiceDto,
    @Session() session: UserSession,
  ) {
    const { buildingId, ...input } = body;
    return this.catalog.createService(
      { organizationId, actorId: session.user.id },
      buildingId,
      input,
    );
  }

  @Get()
  @RequirePermission("catalog.view")
  list(@Param("organizationId", ParseUUIDPipe) organizationId: string, @Query() query: ListQuery) {
    return this.catalog.listServices(organizationId, query.buildingId);
  }

  @Get(":serviceId")
  @RequirePermission("catalog.view")
  get(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
  ) {
    return this.catalog.getService(organizationId, serviceId);
  }

  @Put(":serviceId")
  @RequirePermission("catalog.manage")
  update(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Body() body: ServiceDto,
    @Session() session: UserSession,
  ) {
    return this.catalog.updateService(
      { organizationId, actorId: session.user.id },
      serviceId,
      body,
    );
  }

  @Post(":serviceId/resources")
  @RequirePermission("catalog.manage")
  addResource(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Body() body: ResourceDto,
    @Session() session: UserSession,
  ) {
    return this.catalog.addResource({ organizationId, actorId: session.user.id }, serviceId, body);
  }

  @Put(":serviceId/resources/:resourceId")
  @RequirePermission("catalog.manage")
  updateResource(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Param("resourceId", ParseUUIDPipe) resourceId: string,
    @Body() body: UpdateResourceDto,
    @Session() session: UserSession,
  ) {
    return this.catalog.updateResource(
      { organizationId, actorId: session.user.id },
      serviceId,
      resourceId,
      body,
    );
  }

  @Post(":serviceId/items")
  @RequirePermission("catalog.manage")
  addItem(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Body() body: ItemDto,
    @Session() session: UserSession,
  ) {
    return this.catalog.addItem({ organizationId, actorId: session.user.id }, serviceId, body);
  }

  @Put(":serviceId/items/:itemId")
  @RequirePermission("catalog.manage")
  updateItem(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body() body: ItemDto,
    @Session() session: UserSession,
  ) {
    return this.catalog.updateItem(
      { organizationId, actorId: session.user.id },
      serviceId,
      itemId,
      body,
    );
  }

  @Put(":serviceId/cancellation-policy")
  @RequirePermission("catalog.manage")
  setCancellationPolicy(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Body() body: CancellationPolicyDto,
    @Session() session: UserSession,
  ) {
    return this.catalog.setCancellationPolicy(
      { organizationId, actorId: session.user.id },
      serviceId,
      body.tiers,
    );
  }

  @Put(":serviceId/custom-fields")
  @RequirePermission("catalog.manage")
  setCustomFields(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("serviceId", ParseUUIDPipe) serviceId: string,
    @Body() body: CustomFieldsDto,
    @Session() session: UserSession,
  ) {
    return this.catalog.setCustomFields(
      { organizationId, actorId: session.user.id },
      serviceId,
      body.fields,
    );
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { RequirePermission } from "../access/require-permission.ts";
import { BUILDING_TYPES, type BuildingType } from "../db/schema/index.ts";
import { BuildingsService } from "./buildings.service.ts";
import { CLOCK_TIME } from "./time.ts";

class CreateBuildingDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ enum: BUILDING_TYPES })
  @IsEnum(BUILDING_TYPES)
  type!: BuildingType;

  @ApiProperty({ example: "America/Mexico_City" })
  @IsString()
  timeZone!: string;
}

class OpeningDayDto {
  @ApiProperty({ minimum: 0, maximum: 6, description: "0 is Sunday" })
  @IsInt()
  @Min(0)
  @Max(6)
  weekday!: number;

  @ApiProperty({ example: "08:00" })
  @Matches(CLOCK_TIME)
  opensAt!: string;

  @ApiProperty({ example: "19:00" })
  @Matches(CLOCK_TIME)
  closesAt!: string;
}

class OpeningHoursDto {
  @ApiProperty({ type: [OpeningDayDto] })
  @IsArray()
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => OpeningDayDto)
  days!: OpeningDayDto[];
}

class ClosureDto {
  @ApiProperty({ example: "2026-12-25" })
  @IsString()
  day!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

class FloorDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @ApiProperty({ description: "0 is the ground floor, negative is underground" })
  @IsInt()
  @Min(-20)
  @Max(200)
  level!: number;
}

@Controller("organizations/:organizationId/buildings")
export class BuildingsController {
  constructor(private readonly buildings: BuildingsService) {}

  @Post()
  @RequirePermission("buildings.manage")
  create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: CreateBuildingDto,
    @Session() session: UserSession,
  ) {
    return this.buildings.create({ organizationId, actorId: session.user.id }, body);
  }

  @Get()
  @RequirePermission("buildings.view")
  list(@Param("organizationId", ParseUUIDPipe) organizationId: string) {
    return this.buildings.list(organizationId);
  }

  @Get(":buildingId")
  @RequirePermission("buildings.view")
  get(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("buildingId", ParseUUIDPipe) buildingId: string,
  ) {
    return this.buildings.get(organizationId, buildingId);
  }

  @Put(":buildingId/opening-hours")
  @RequirePermission("buildings.manage")
  setOpeningHours(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("buildingId", ParseUUIDPipe) buildingId: string,
    @Body() body: OpeningHoursDto,
    @Session() session: UserSession,
  ) {
    return this.buildings.setOpeningHours(
      { organizationId, actorId: session.user.id },
      buildingId,
      body.days,
    );
  }

  @Post(":buildingId/closures")
  @RequirePermission("buildings.manage")
  addClosure(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("buildingId", ParseUUIDPipe) buildingId: string,
    @Body() body: ClosureDto,
    @Session() session: UserSession,
  ) {
    return this.buildings.addClosure(
      { organizationId, actorId: session.user.id },
      buildingId,
      body,
    );
  }

  @Delete(":buildingId/closures/:closureId")
  @HttpCode(204)
  @RequirePermission("buildings.manage")
  async removeClosure(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("buildingId", ParseUUIDPipe) buildingId: string,
    @Param("closureId", ParseUUIDPipe) closureId: string,
    @Session() session: UserSession,
  ) {
    await this.buildings.removeClosure(
      { organizationId, actorId: session.user.id },
      buildingId,
      closureId,
    );
  }

  @Post(":buildingId/floors")
  @RequirePermission("buildings.manage")
  addFloor(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("buildingId", ParseUUIDPipe) buildingId: string,
    @Body() body: FloorDto,
    @Session() session: UserSession,
  ) {
    return this.buildings.addFloor({ organizationId, actorId: session.user.id }, buildingId, body);
  }
}

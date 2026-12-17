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
import { ArrayMaxSize, IsArray, IsString, IsUUID, MaxLength, MinLength } from "class-validator";
import { PERMISSIONS } from "./permissions.ts";
import { RequirePermission } from "./require-permission.ts";
import { RolesService } from "./roles.service.ts";

class RoleDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @ApiProperty({ type: [String], description: "Keys from GET /permissions" })
  @IsArray()
  @ArrayMaxSize(PERMISSIONS.length)
  @IsString({ each: true })
  permissions!: string[];
}

class AssignRoleDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  roleId!: string;
}

@Controller()
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /** The fixed catalog Organizations combine into Roles. */
  @Get("permissions")
  catalog() {
    return PERMISSIONS;
  }

  @Get("organizations/:organizationId/roles")
  @RequirePermission("roles.manage")
  list(@Param("organizationId", ParseUUIDPipe) organizationId: string) {
    return this.roles.list(organizationId);
  }

  @Post("organizations/:organizationId/roles")
  @RequirePermission("roles.manage")
  create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: RoleDto,
    @Session() session: UserSession,
  ) {
    return this.roles.create({ organizationId, actorId: session.user.id }, body);
  }

  @Put("organizations/:organizationId/roles/:roleId")
  @RequirePermission("roles.manage")
  update(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("roleId", ParseUUIDPipe) roleId: string,
    @Body() body: RoleDto,
    @Session() session: UserSession,
  ) {
    return this.roles.update({ organizationId, actorId: session.user.id }, roleId, body);
  }

  @Delete("organizations/:organizationId/roles/:roleId")
  @HttpCode(204)
  @RequirePermission("roles.manage")
  async remove(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("roleId", ParseUUIDPipe) roleId: string,
    @Session() session: UserSession,
  ) {
    await this.roles.remove({ organizationId, actorId: session.user.id }, roleId);
  }

  @Get("organizations/:organizationId/members")
  @RequirePermission("people.view")
  members(@Param("organizationId", ParseUUIDPipe) organizationId: string) {
    return this.roles.members(organizationId);
  }

  @Put("organizations/:organizationId/members/:personId/role")
  @HttpCode(204)
  @RequirePermission("roles.manage")
  async assign(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("personId", ParseUUIDPipe) personId: string,
    @Body() body: AssignRoleDto,
    @Session() session: UserSession,
  ) {
    await this.roles.assign({ organizationId, actorId: session.user.id }, personId, body.roleId);
  }
}

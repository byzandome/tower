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
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";
import { RequirePermission } from "../access/require-permission.ts";
import { CLIENT_ACCOUNT_KINDS, type ClientAccountKind } from "../db/schema/index.ts";
import { ClientAccountsService } from "./client-accounts.service.ts";

class CreateClientAccountDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ enum: CLIENT_ACCOUNT_KINDS })
  @IsEnum(CLIENT_ACCOUNT_KINDS)
  kind!: ClientAccountKind;
}

class SetBuildingsDto {
  @ApiProperty({ type: [String], format: "uuid" })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  buildingIds!: string[];
}

class SetOwnerDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  personId!: string;
}

class InviteMemberDto {
  @ApiProperty({ format: "email" })
  @IsEmail()
  email!: string;
}

@Controller("organizations/:organizationId/client-accounts")
export class ClientAccountsController {
  constructor(private readonly accounts: ClientAccountsService) {}

  @Post()
  @RequirePermission("client_accounts.manage")
  create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: CreateClientAccountDto,
    @Session() session: UserSession,
  ) {
    return this.accounts.create({ organizationId, actorId: session.user.id }, body);
  }

  @Get()
  @RequirePermission("client_accounts.view")
  list(@Param("organizationId", ParseUUIDPipe) organizationId: string) {
    return this.accounts.list(organizationId);
  }

  @Get(":clientAccountId")
  @RequirePermission("client_accounts.view")
  get(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
  ) {
    return this.accounts.get(organizationId, clientAccountId);
  }

  @Put(":clientAccountId/buildings")
  @RequirePermission("client_accounts.manage")
  setBuildings(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Body() body: SetBuildingsDto,
    @Session() session: UserSession,
  ) {
    return this.accounts.setBuildings(
      { organizationId, actorId: session.user.id },
      clientAccountId,
      body.buildingIds,
    );
  }

  @Put(":clientAccountId/owner")
  @RequirePermission("client_accounts.manage")
  setOwner(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Body() body: SetOwnerDto,
    @Session() session: UserSession,
  ) {
    return this.accounts.setOwner(
      { organizationId, actorId: session.user.id },
      clientAccountId,
      body.personId,
    );
  }

  /** The Account Owner invites their own Members; Organization administrators may too. */
  @Post(":clientAccountId/invitations")
  invite(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Body() body: InviteMemberDto,
    @Session() session: UserSession,
  ) {
    return this.accounts.invite(
      { organizationId, actorId: session.user.id },
      clientAccountId,
      body.email,
    );
  }

  @Delete(":clientAccountId/members/:personId")
  @HttpCode(204)
  async removeMember(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("clientAccountId", ParseUUIDPipe) clientAccountId: string,
    @Param("personId", ParseUUIDPipe) personId: string,
    @Session() session: UserSession,
  ) {
    await this.accounts.removeMember(
      { organizationId, actorId: session.user.id },
      clientAccountId,
      personId,
    );
  }
}

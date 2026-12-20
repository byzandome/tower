import { Body, Controller, Param, ParseUUIDPipe, Put } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { IsIn } from "class-validator";
import { LOCALES, type Locale } from "../i18n/i18n.ts";
import { OrganizationsService } from "./organizations.service.ts";
import { RequirePermission } from "./require-permission.ts";

class LocaleDto {
  @ApiProperty({ enum: LOCALES })
  @IsIn(LOCALES)
  locale!: Locale;
}

@Controller("organizations/:organizationId")
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  /** The language of invitations and other messages to people without an account. */
  @Put("locale")
  @RequirePermission("organization.update")
  setLocale(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: LocaleDto,
    @Session() session: UserSession,
  ) {
    return this.organizations.setDefaultLocale(organizationId, session.user.id, body.locale);
  }
}

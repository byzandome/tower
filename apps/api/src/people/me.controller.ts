import { Body, Controller, Get, Put } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { IsIn } from "class-validator";
import { LOCALES, type Locale } from "../i18n/i18n.ts";
import { PeopleService } from "./people.service.ts";

class LocaleDto {
  @ApiProperty({ enum: LOCALES })
  @IsIn(LOCALES)
  locale!: Locale;
}

@Controller("me")
export class MeController {
  constructor(private readonly people: PeopleService) {}

  @Get()
  me(@Session() session: UserSession) {
    return this.people.me(session.user.id);
  }

  /** Apps call this when the person changes the language, and adopt `locale` of `GET /me` at sign-in. */
  @Put("locale")
  setLocale(@Body() body: LocaleDto, @Session() session: UserSession) {
    return this.people.setLocale(session.user.id, body.locale);
  }
}

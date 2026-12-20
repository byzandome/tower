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
  Query,
} from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { LOCALES, type Locale } from "../i18n/i18n.ts";
import { PUSH_PLATFORMS, type PushPlatform } from "../db/schema/index.ts";
import { NotificationsService } from "./notifications.service.ts";

class InboxQuery {
  @ApiProperty({ required: false, default: false })
  @IsOptional()
  @Transform(({ value }) => value === "true" || value === true)
  @IsBoolean()
  unread?: boolean;

  @ApiProperty({ required: false, minimum: 1, maximum: 100, default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiProperty({ required: false, description: "createdAt of the last item of the previous page" })
  @IsOptional()
  @IsISO8601({ strict: true })
  before?: string;
}

class DeviceDto {
  @ApiProperty({ enum: PUSH_PLATFORMS })
  @IsEnum(PUSH_PLATFORMS)
  platform!: PushPlatform;

  @ApiProperty()
  @IsString()
  @MinLength(8)
  @MaxLength(512)
  token!: string;

  @ApiProperty({
    enum: LOCALES,
    required: false,
    description: "The language the app shows now. Defaults to the language of the account",
  })
  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;
}

class PreferencesDto {
  @ApiProperty()
  @IsBoolean()
  push!: boolean;

  @ApiProperty()
  @IsBoolean()
  email!: boolean;
}

@Controller("me")
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get("notifications")
  inbox(@Query() query: InboxQuery, @Session() session: UserSession) {
    return this.notifications.inbox(session.user.id, {
      unreadOnly: query.unread ?? false,
      limit: query.limit ?? 30,
      before: query.before ? new Date(query.before) : undefined,
    });
  }

  @Get("notifications/unread-count")
  unread(@Session() session: UserSession) {
    return this.notifications.unreadCount(session.user.id);
  }

  @Post("notifications/read-all")
  @HttpCode(200)
  readAll(@Session() session: UserSession) {
    return this.notifications.markAllRead(session.user.id);
  }

  @Post("notifications/:id/read")
  @HttpCode(200)
  read(@Param("id", ParseUUIDPipe) id: string, @Session() session: UserSession) {
    return this.notifications.markRead(session.user.id, id);
  }

  @Put("devices")
  registerDevice(@Body() body: DeviceDto, @Session() session: UserSession) {
    return this.notifications.registerDevice(
      session.user.id,
      body.platform,
      body.token,
      body.locale,
    );
  }

  @Delete("devices/:token")
  @HttpCode(204)
  async removeDevice(@Param("token") token: string, @Session() session: UserSession) {
    await this.notifications.removeDevice(session.user.id, token);
  }

  @Get("notification-preferences")
  preferences(@Session() session: UserSession) {
    return this.notifications.preferences(session.user.id);
  }

  @Put("notification-preferences")
  setPreferences(@Body() body: PreferencesDto, @Session() session: UserSession) {
    return this.notifications.setPreferences(session.user.id, body);
  }
}

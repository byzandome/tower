import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { AllowAnonymous, Session, type UserSession } from "@thallesp/nestjs-better-auth";
import { IsEmail, IsString, IsUUID, MaxLength, MinLength } from "class-validator";
import { InvitationsService } from "./invitations.service.ts";
import { RateLimit, RateLimitGuard } from "../rate-limit/rate-limit.guard.ts";
import { RequirePermission } from "./require-permission.ts";

class InviteDto {
  @ApiProperty({ format: "email" })
  @IsEmail()
  email!: string;

  @ApiProperty({ format: "uuid" })
  @IsUUID()
  roleId!: string;
}

class AcceptNewPersonDto {
  @ApiProperty()
  @IsString()
  token!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ minLength: 12 })
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;
}

class AcceptDto {
  @ApiProperty()
  @IsString()
  token!: string;
}

@Controller()
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post("organizations/:organizationId/invitations")
  @RequirePermission("people.invite")
  invite(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() body: InviteDto,
    @Session() session: UserSession,
  ) {
    return this.invitations.invite({
      organizationId,
      email: body.email,
      roleId: body.roleId,
      invitedBy: session.user.id,
    });
  }

  /** For someone without an account: the invitation token proves control of the email. */
  @Post("invitations/accept")
  @AllowAnonymous()
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: "invitations-accept", limit: 20, windowSeconds: 600 })
  @HttpCode(201)
  acceptAsNewPerson(@Body() body: AcceptNewPersonDto) {
    return this.invitations.acceptAsNewPerson(body);
  }

  /** For someone already signed in whose email matches the invitation. */
  @Post("invitations/join")
  @HttpCode(201)
  join(@Body() body: AcceptDto, @Session() session: UserSession) {
    return this.invitations.acceptAsSignedIn({
      token: body.token,
      personId: session.user.id,
      personEmail: session.user.email,
    });
  }
}

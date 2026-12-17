import { Controller, Get } from "@nestjs/common";
import { Session, type UserSession } from "@thallesp/nestjs-better-auth";

@Controller("me")
export class MeController {
  @Get()
  me(@Session() session: UserSession) {
    return { id: session.user.id, name: session.user.name, email: session.user.email };
  }
}

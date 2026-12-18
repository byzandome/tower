import { Module } from "@nestjs/common";
import { AuditService } from "../audit/audit.service.ts";
import { BookingController } from "./booking.controller.ts";
import { BookingService } from "./booking.service.ts";

@Module({
  controllers: [BookingController],
  providers: [BookingService, AuditService],
  exports: [BookingService],
})
export class BookingModule {}

import { Controller, Get, Param, ParseUUIDPipe, Query } from "@nestjs/common";
import { ApiQuery } from "@nestjs/swagger";
import { RequirePermission } from "../access/require-permission.ts";
import { AuditService } from "./audit.service.ts";

@Controller("organizations/:organizationId/audit-records")
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermission("audit.view")
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiQuery({
    name: "before",
    required: false,
    type: String,
    description: "ISO date of the last item of the previous page",
  })
  list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query("limit") limit?: string,
    @Query("before") before?: string,
  ) {
    const size = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const cursor = before ? new Date(before) : undefined;
    return this.audit.list(organizationId, {
      limit: size,
      before: cursor && !Number.isNaN(cursor.getTime()) ? cursor : undefined,
    });
  }
}

import { Controller, Get, Header, Param, ParseUUIDPipe, Query } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { IsISO8601, IsOptional, IsUUID } from "class-validator";
import { RequirePermission } from "../access/require-permission.ts";
import { ReportsService } from "./reports.service.ts";

class RangeQuery {
  @ApiProperty({ example: "2026-12-01T00:00:00Z", description: "Included" })
  @IsISO8601({ strict: true })
  from!: string;

  @ApiProperty({ example: "2027-01-01T00:00:00Z", description: "Not included" })
  @IsISO8601({ strict: true })
  to!: string;
}

class ServiceRangeQuery extends RangeQuery {
  @ApiProperty({ required: false, format: "uuid" })
  @IsOptional()
  @IsUUID()
  serviceId?: string;
}

const range = (q: RangeQuery) => ({ from: new Date(q.from), to: new Date(q.to) });
const ORG = "organizations/:organizationId/reports";
const CSV = (name: string) => ({
  type: "text/csv; charset=utf-8",
  disposition: `attachment; filename="${name}.csv"`,
});

@Controller(ORG)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get("dashboard")
  @RequirePermission("reports.view")
  dashboard(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query() query: RangeQuery,
  ) {
    return this.reports.dashboard(organizationId, range(query));
  }

  @Get("reservations.csv")
  @RequirePermission("reports.view")
  @Header("content-type", CSV("reservations").type)
  @Header("content-disposition", CSV("reservations").disposition)
  reservations(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query() query: ServiceRangeQuery,
  ) {
    return this.reports.reservationsCsv(organizationId, range(query), query.serviceId);
  }

  @Get("credits.csv")
  @RequirePermission("reports.view")
  @Header("content-type", CSV("credits").type)
  @Header("content-disposition", CSV("credits").disposition)
  credits(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query() query: RangeQuery,
  ) {
    return this.reports.creditsCsv(organizationId, range(query));
  }

  @Get("requests.csv")
  @RequirePermission("reports.view")
  @Header("content-type", CSV("requests").type)
  @Header("content-disposition", CSV("requests").disposition)
  requests(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query() query: ServiceRangeQuery,
  ) {
    return this.reports.requestsCsv(organizationId, range(query), query.serviceId);
  }

  @Get("audit.csv")
  @RequirePermission("audit.view")
  @Header("content-type", CSV("audit").type)
  @Header("content-disposition", CSV("audit").disposition)
  audit(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query() query: RangeQuery,
  ) {
    return this.reports.auditCsv(organizationId, range(query));
  }
}

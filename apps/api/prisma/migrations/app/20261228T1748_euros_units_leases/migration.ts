#!/usr/bin/env -S bun
import { readFileSync } from 'node:fs';
import type { Contract as Start } from '../../snapshots/381f87c6317c876ebf81cad41575efcf22d991045889e83be323460ef4aab83f/contract';
import startContract from '../../snapshots/381f87c6317c876ebf81cad41575efcf22d991045889e83be323460ef4aab83f/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a7c4278d6035d3f37e3df802447ecb6f403af584de3626af993fcdae8317544e/contract';
import endContract from '../../snapshots/a7c4278d6035d3f37e3df802447ecb6f403af584de3626af993fcdae8317544e/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  rawSql,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'lease_kind',
        members: ['primary_home', 'seasonal', 'commercial', 'other'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'unit_kind',
        members: ['home', 'office', 'retail', 'parking', 'storage'],
      }),
      this.dropTable({ schema: 'public', table: 'allocations' }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'catalog_items',
        constraint: 'catalog_items_price_99b06878',
      }),
      this.dropColumn({ schema: 'public', table: 'catalog_items', column: 'price_credits' }),
      this.dropTable({ schema: 'public', table: 'credit_requests' }),
      this.dropTable({ schema: 'public', table: 'ledger_entries' }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'request_items',
        constraint: 'request_items_quantity_4529b8f0',
      }),
      this.dropColumn({ schema: 'public', table: 'request_items', column: 'unit_credits' }),
      this.dropColumn({ schema: 'public', table: 'reservations', column: 'credits_cost' }),
      this.dropColumn({ schema: 'public', table: 'reservations', column: 'credits_refunded' }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'service_requests',
        constraint: 'service_requests_cost_13f40f2a',
      }),
      this.dropColumn({ schema: 'public', table: 'service_requests', column: 'credits_cost' }),
      this.dropColumn({ schema: 'public', table: 'service_requests', column: 'credits_refunded' }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'services',
        constraint: 'services_booking_rules_1cd04685',
      }),
      this.dropColumn({ schema: 'public', table: 'services', column: 'credits_per_slot' }),
      this.dropTable({ schema: 'public', table: 'wallets' }),
      this.dropNativeEnumType({ schema: 'public', typeName: 'credit_request_status' }),
      this.dropNativeEnumType({ schema: 'public', typeName: 'ledger_kind' }),
      this.createTable({
        schema: 'public',
        table: 'leases',
        columns: [
          col('access_closed_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('deposit_cents', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('ended_on', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('ends_on', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('kind', '"lease_kind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'lease_kind' } },
          }),
          col('landlord_account_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('lessee_account_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('rent_cents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('starts_on', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('unit_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'leases_amounts_7b3920a5',
            sql`(rent_cents >= 0) AND (deposit_cents >= 0)`,
          ),
          checkExpression(
            'leases_day_order_d6dae90c',
            sql`((ends_on IS NULL) OR (ends_on >= starts_on)) AND ((ended_on IS NULL) OR (ended_on >= starts_on))`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'units',
        columns: [
          col('building_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('cadastral_reference', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('floor_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('kind', '"unit_kind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'unit_kind' } },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('owner_account_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'catalog_items',
        column: col('price_cents', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'invitations',
        column: col('member_role', '"member_role"', {
          notNull: true,
          default: lit('member'),
          codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'member_role' } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'request_items',
        column: col('unit_price_cents', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'reservations',
        column: col('cost_cents', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'reservations',
        column: col('refunded_cents', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'service_requests',
        column: col('cost_cents', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'service_requests',
        column: col('refunded_cents', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'services',
        column: col('price_per_slot_cents', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'catalog_items',
        constraint: 'catalog_items_price_e66f0bc2',
        expression: sql`price_cents >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'request_items',
        constraint: 'request_items_quantity_eb92ec73',
        expression: sql`(quantity >= 1) AND (unit_price_cents >= 0)`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'service_requests',
        constraint: 'service_requests_cost_cc295134',
        expression: sql`cost_cents >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'services',
        constraint: 'services_booking_rules_e61a5499',
        expression: sql`(NOT reservable) OR ((slot_minutes > 0) AND (price_per_slot_cents >= 0) AND (min_slots >= 1) AND (max_slots >= min_slots) AND (advance_days >= 0) AND (lead_minutes >= 0) AND (buffer_minutes >= 0))`,
      }),
      this.addUnique({
        schema: 'public',
        table: 'units',
        constraint: 'units_buildingId_name_unique',
        columns: ['building_id', 'name'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'units',
        constraint: 'units_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'units',
        constraint: 'units_organizationId_cadastralReference_unique',
        columns: ['organization_id', 'cadastral_reference'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'leases',
        index: 'leases_landlord_account_id_index',
        columns: ['landlord_account_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'leases',
        index: 'leases_lessee_account_id_index',
        columns: ['lessee_account_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'leases',
        index: 'leases_organization_id_starts_on_index',
        columns: ['organization_id', 'starts_on'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'units',
        index: 'units_owner_account_id_index',
        columns: ['owner_account_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'leases',
        foreignKey: {
          name: 'leases_landlord_account_fk',
          columns: ['landlord_account_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'client_accounts',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'leases',
        foreignKey: {
          name: 'leases_lessee_account_fk',
          columns: ['lessee_account_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'client_accounts',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'leases',
        foreignKey: {
          name: 'leases_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'leases',
        foreignKey: {
          name: 'leases_unit_fk',
          columns: ['unit_id', 'organization_id'],
          references: { schema: 'public', table: 'units', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'units',
        foreignKey: {
          name: 'units_building_fk',
          columns: ['building_id', 'organization_id'],
          references: { schema: 'public', table: 'buildings', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'units',
        foreignKey: {
          name: 'units_floor_fk',
          columns: ['floor_id', 'organization_id'],
          references: { schema: 'public', table: 'floors', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'units',
        foreignKey: {
          name: 'units_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'units',
        foreignKey: {
          name: 'units_owner_account_fk',
          columns: ['owner_account_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'client_accounts',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      // Written by hand: see custom.sql.
      rawSql({
        id: 'tower.custom.euros_units_leases',
        label: 'Prices, permissions and the lease overlap constraint',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        postcheck: [],
        execute: [
          {
            description: 'custom.sql',
            sql: readFileSync(new URL('./custom.sql', import.meta.url), 'utf8'),
          },
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/988667cf0434a223c6c146258e699c4177947324007b764ceeea5cfce1d982ac/contract';
import endContract from '../../snapshots/988667cf0434a223c6c146258e699c4177947324007b764ceeea5cfce1d982ac/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a7c4278d6035d3f37e3df802447ecb6f403af584de3626af993fcdae8317544e/contract';
import startContract from '../../snapshots/a7c4278d6035d3f37e3df802447ecb6f403af584de3626af993fcdae8317544e/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'expense_kind',
        members: [
          'community_fee',
          'property_tax',
          'insurance',
          'electricity',
          'water',
          'gas',
          'repair',
          'other',
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'expense_documents',
        columns: [
          col('content', 'bytea', { notNull: true, codecRef: { codecId: 'pg/bytea@1' } }),
          col('content_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('expense_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('size_bytes', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['expense_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'expenses',
        columns: [
          col('amount_cents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('building_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('invoice_number', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('issued_on', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('kind', '"expense_kind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'expense_kind' } },
          }),
          col('lease_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('owner_account_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('paid_on', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('supplier', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('unit_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('vat_cents', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'expenses_amounts_d02ece9d',
            sql`(amount_cents > 0) AND ((vat_cents IS NULL) OR ((vat_cents >= 0) AND (vat_cents <= amount_cents)))`,
          ),
          checkExpression(
            'expenses_lease_has_unit_6d9807bb',
            sql`(lease_id IS NULL) OR (unit_id IS NOT NULL)`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'leases',
        constraint: 'leases_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'expenses',
        index: 'expenses_lease_id_index',
        columns: ['lease_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'expenses',
        index: 'expenses_organization_id_issued_on_index',
        columns: ['organization_id', 'issued_on'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'expenses',
        index: 'expenses_owner_account_id_index',
        columns: ['owner_account_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'expenses',
        index: 'expenses_unit_id_index',
        columns: ['unit_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'expense_documents',
        foreignKey: {
          name: 'expense_documents_expense_id_expenses_id_fk',
          columns: ['expense_id'],
          references: { schema: 'public', table: 'expenses', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'expenses',
        foreignKey: {
          name: 'expenses_building_fk',
          columns: ['building_id', 'organization_id'],
          references: { schema: 'public', table: 'buildings', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'expenses',
        foreignKey: {
          name: 'expenses_lease_fk',
          columns: ['lease_id', 'organization_id'],
          references: { schema: 'public', table: 'leases', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'expenses',
        foreignKey: {
          name: 'expenses_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'expenses',
        foreignKey: {
          name: 'expenses_owner_account_fk',
          columns: ['owner_account_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'client_accounts',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'expenses',
        foreignKey: {
          name: 'expenses_unit_fk',
          columns: ['unit_id', 'organization_id'],
          references: { schema: 'public', table: 'units', columns: ['id', 'organization_id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

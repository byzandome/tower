#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/988667cf0434a223c6c146258e699c4177947324007b764ceeea5cfce1d982ac/contract';
import startContract from '../../snapshots/988667cf0434a223c6c146258e699c4177947324007b764ceeea5cfce1d982ac/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9ea16ffa78960988bd989ff0a26af47f7d352da57fb8b948f2d5b2aa9db5b81f/contract';
import endContract from '../../snapshots/9ea16ffa78960988bd989ff0a26af47f7d352da57fb8b948f2d5b2aa9db5b81f/contract.json' with { type: 'json' };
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
        typeName: 'meter_kind',
        members: ['electricity', 'water'],
      }),
      this.createTable({
        schema: 'public',
        table: 'meter_hours',
        columns: [
          col('amounts', 'int4[]', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1', many: true },
          }),
          col('day', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('meter_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['meter_id', 'day'], { name: 'meter_hours_meter_id_day_pk' }),
          checkExpression(
            'meter_hours_amounts_elem_not_null_dfd80d0c',
            sql`array_position("amounts", NULL) IS NULL`,
          ),
          checkExpression('meter_hours_whole_day_15d432c4', sql`cardinality(amounts) = 24`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'meter_readings',
        columns: [
          col('amount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('day', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('meter_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['meter_id', 'day'], { name: 'meter_readings_meter_id_day_pk' }),
          checkExpression('meter_readings_amount_2ce36fec', sql`amount >= 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'meters',
        columns: [
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('kind', '"meter_kind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'meter_kind' } },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('tariff', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('unit_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'meters',
        constraint: 'meters_personId_unitId_kind_unique',
        columns: ['person_id', 'unit_id', 'kind'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'meters',
        index: 'meters_unit_id_index',
        columns: ['unit_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'meter_hours',
        foreignKey: {
          name: 'meter_hours_meter_id_meters_id_fk',
          columns: ['meter_id'],
          references: { schema: 'public', table: 'meters', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'meter_readings',
        foreignKey: {
          name: 'meter_readings_meter_id_meters_id_fk',
          columns: ['meter_id'],
          references: { schema: 'public', table: 'meters', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'meters',
        foreignKey: {
          name: 'meters_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'meters',
        foreignKey: {
          name: 'meters_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'meters',
        foreignKey: {
          name: 'meters_unit_fk',
          columns: ['unit_id', 'organization_id'],
          references: { schema: 'public', table: 'units', columns: ['id', 'organization_id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

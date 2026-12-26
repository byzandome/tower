#!/usr/bin/env -S bun
import { readFileSync } from 'node:fs';
import type { Contract as End } from '../../snapshots/381f87c6317c876ebf81cad41575efcf22d991045889e83be323460ef4aab83f/contract';
import endContract from '../../snapshots/381f87c6317c876ebf81cad41575efcf22d991045889e83be323460ef4aab83f/contract.json' with { type: 'json' };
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

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'access_request_status',
        members: ['pending', 'approved', 'rejected'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'building_type',
        members: ['office', 'residential'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'client_account_kind',
        members: ['company', 'residential_unit'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'credit_request_status',
        members: ['pending', 'approved', 'rejected'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'custom_field_type',
        members: ['text', 'number', 'boolean', 'select'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'data_subject_request_status',
        members: ['pending', 'completed', 'rejected'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'data_subject_request_type',
        members: ['access', 'export', 'correction', 'deletion', 'objection'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'delivery_status',
        members: ['sent', 'failed', 'skipped'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ledger_kind',
        members: ['adjustment', 'recharge', 'reservation', 'refund', 'request', 'request_refund'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'member_role',
        members: ['owner', 'member'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'message_channel',
        members: ['email', 'push', 'inbox'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'push_platform',
        members: ['ios', 'android'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'request_status',
        members: ['open', 'delivered', 'cancelled'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'reservation_status',
        members: ['confirmed', 'cancelled'],
      }),
      this.createTable({
        schema: 'public',
        table: 'access_requests',
        columns: [
          col('building_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('decided_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('decided_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('message', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', '"access_request_status"', {
            notNull: true,
            default: lit('pending'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'access_request_status' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'allocations',
        columns: [
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('monthly_limit', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('updated_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('wallet_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('allocations_limit_not_negative_40a541f8', sql`monthly_limit >= 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'audit_records',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actor_kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actor_person_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('metadata', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('occurred_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('organization_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('subject_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('subject_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'building_closures',
        columns: [
          col('building_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('day', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'building_opening_hours',
        columns: [
          col('building_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('closes_at', 'time(6)', {
            notNull: true,
            codecRef: { codecId: 'pg/time-string@1', typeParams: { precision: 6 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('opens_at', 'time(6)', {
            notNull: true,
            codecRef: { codecId: 'pg/time-string@1', typeParams: { precision: 6 } },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('weekday', 'int2', { notNull: true, codecRef: { codecId: 'pg/int2@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('opens_before_closes_43f260d4', sql`opens_at < closes_at`),
          checkExpression('weekday_range_c4f9f667', sql`(weekday >= 0) AND (weekday <= 6)`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'buildings',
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
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('time_zone', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', '"building_type"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'building_type' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'cancellation_tiers',
        columns: [
          col('hours_before', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('refund_percent', 'int2', { notNull: true, codecRef: { codecId: 'pg/int2@1' } }),
          col('service_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'cancellation_tiers_range_3edca6db',
            sql`(hours_before >= 0) AND ((refund_percent >= 0) AND (refund_percent <= 100))`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'catalog_items',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('daily_stock', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('last_reset_on', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('price_credits', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('service_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('stock_remaining', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('catalog_items_price_99b06878', sql`price_credits >= 0`),
          checkExpression(
            'catalog_items_stock_d14ad346',
            sql`((daily_stock IS NULL) AND (stock_remaining IS NULL)) OR ((daily_stock >= 0) AND ((stock_remaining >= 0) AND (stock_remaining <= daily_stock)))`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'client_account_buildings',
        columns: [
          col('building_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('client_account_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['client_account_id', 'building_id'], {
            name: 'client_account_buildings_client_account_id_building_id_pk',
          }),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'client_account_members',
        columns: [
          col('client_account_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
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
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('role', '"member_role"', {
            notNull: true,
            default: lit('member'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'member_role' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'client_accounts',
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
          col('kind', '"client_account_kind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'client_account_kind' } },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'consents',
        columns: [
          col('accepted_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('privacy_notice_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'credit_requests',
        columns: [
          col('amount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('decided_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('decided_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('period', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"credit_request_status"', {
            notNull: true,
            default: lit('pending'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'credit_request_status' } },
          }),
          col('wallet_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('credit_requests_amount_positive_2612d8b9', sql`amount > 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'data_subject_requests',
        columns: [
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('details', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('resolution_note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('resolved_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('resolved_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', '"data_subject_request_status"', {
            notNull: true,
            default: lit('pending'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'data_subject_request_status' },
            },
          }),
          col('type', '"data_subject_request_type"', {
            notNull: true,
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'data_subject_request_type' },
            },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'floors',
        columns: [
          col('building_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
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
          col('level', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'fulfillment_team_members',
        columns: [
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('service_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['service_id', 'person_id'], {
            name: 'fulfillment_team_members_service_id_person_id_pk',
          }),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'invitations',
        columns: [
          col('accepted_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('client_account_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('expires_at', 'timestamptz(6)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('invited_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('revoked_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('role_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('token_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'invitations_one_target_fd6d07eb',
            sql`(role_id IS NULL) <> (client_account_id IS NULL)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'ledger_entries',
        columns: [
          col('amount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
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
          col('kind', '"ledger_kind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ledger_kind' } },
          }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('period', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('person_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('request_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('reservation_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('wallet_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('ledger_entries_amount_not_zero_35de521b', sql`amount <> 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'memberships',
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
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('role_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'message_deliveries',
        columns: [
          col('at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('channel', '"message_channel"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'message_channel' } },
          }),
          col('error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('message_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', '"delivery_status"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'delivery_status' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'messages',
        columns: [
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('data', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('locale', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'news_posts',
        columns: [
          col('archived_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('body', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('building_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('created_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('pinned', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('published_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'notification_preferences',
        columns: [
          col('email', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('push', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('updated_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
        ],
        constraints: [primaryKey(['person_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'notifications',
        columns: [
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('data', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('read_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'organizations',
        columns: [
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('default_locale', 'text', {
            notNull: true,
            default: lit('en'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'organizations_locale_supported_50f97d25',
            sql`default_locale = ANY (ARRAY['en'::text, 'es'::text])`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'people',
        columns: [
          col('created_at', 'timestamp(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 6 } },
          }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('keycloak_sub', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('locale', 'text', {
            notNull: true,
            default: lit('en'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 6 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'people_locale_supported_67addb79',
            sql`locale = ANY (ARRAY['en'::text, 'es'::text])`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'privacy_notices',
        columns: [
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('published_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('published_by', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'push_devices',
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
          col('locale', 'text', {
            notNull: true,
            default: lit('en'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('platform', '"push_platform"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'push_platform' } },
          }),
          col('token', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'push_devices_locale_supported_67addb79',
            sql`locale = ANY (ARRAY['en'::text, 'es'::text])`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'rate_limit_buckets',
        columns: [
          col('hits', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('window_start', 'timestamptz(6)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
        ],
        constraints: [
          primaryKey(['key', 'window_start'], { name: 'rate_limit_buckets_key_window_start_pk' }),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'request_events',
        columns: [
          col('actor_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('occurred_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('request_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('state_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', '"request_status"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'request_status' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'request_items',
        columns: [
          col('catalog_item_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('quantity', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('request_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('unit_credits', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'request_items_quantity_4529b8f0',
            sql`(quantity >= 1) AND (unit_credits >= 0)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'request_states',
        columns: [
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('position', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('service_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('request_states_position_f43e8efc', sql`"position" >= 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'reservations',
        columns: [
          col('blocked_until', 'timestamptz(6)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('cancelled_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('checked_in_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('client_account_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('credits_cost', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('credits_refunded', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('end_reminder_sent_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('ends_at', 'timestamptz(6)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('exclusive', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('fields', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('resource_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('seats', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('service_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('start_reminder_sent_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('starts_at', 'timestamptz(6)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('status', '"reservation_status"', {
            notNull: true,
            default: lit('confirmed'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'reservation_status' } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('reservations_seats_13eb3554', sql`seats >= 1`),
          checkExpression(
            'reservations_time_order_454556d9',
            sql`(starts_at < ends_at) AND (ends_at <= blocked_until)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'resources',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('capacity', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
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
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('service_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('resources_capacity_e29f163d', sql`capacity >= 1`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'retention_policies',
        columns: [
          col('access_requests_days', 'int4', {
            notNull: true,
            default: lit(365),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('audit_months', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('booking_details_months', 'int4', {
            notNull: true,
            default: lit(24),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('invitations_days', 'int4', {
            notNull: true,
            default: lit(90),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('last_run_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('messages_days', 'int4', {
            notNull: true,
            default: lit(180),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('notifications_days', 'int4', {
            notNull: true,
            default: lit(180),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('updated_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
        ],
        constraints: [
          primaryKey(['organization_id']),
          checkExpression(
            'retention_policies_ranges_d3ac3d86',
            sql`((notifications_days >= 30) AND (notifications_days <= 3650)) AND ((access_requests_days >= 30) AND (access_requests_days <= 3650)) AND ((invitations_days >= 7) AND (invitations_days <= 3650)) AND ((messages_days >= 30) AND (messages_days <= 3650)) AND ((booking_details_months >= 6) AND (booking_details_months <= 120)) AND ((audit_months IS NULL) OR ((audit_months >= 12) AND (audit_months <= 120)))`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'roles',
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
          col('is_base', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('permissions', 'text[]', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'roles_permissions_elem_not_null_318e2952',
            sql`array_position("permissions", NULL) IS NULL`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'service_custom_fields',
        columns: [
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('label', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('options', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('position', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('required', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('service_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('type', '"custom_field_type"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'custom_field_type' } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'service_custom_fields_options_elem_not_null_cd282aaa',
            sql`array_position("options", NULL) IS NULL`,
          ),
          checkExpression(
            'service_custom_fields_select_options_0157ad2f',
            sql`(type <> 'select'::custom_field_type) OR (COALESCE(array_length(options, 1), 0) > 0)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'service_requests',
        columns: [
          col('client_account_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('closed_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('credits_cost', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('credits_refunded', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('fields', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('person_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('service_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('state_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', '"request_status"', {
            notNull: true,
            default: lit('open'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'request_status' } },
          }),
          col('updated_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('service_requests_cost_13f40f2a', sql`credits_cost >= 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'services',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('advance_days', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('buffer_minutes', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('building_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('credits_per_slot', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', {
            notNull: true,
            default: fn(sql`gen_random_uuid()`),
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('lead_minutes', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('max_slots', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('min_slots', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('requestable', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('reservable', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('slot_minutes', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'services_booking_rules_1cd04685',
            sql`(NOT reservable) OR ((slot_minutes > 0) AND (credits_per_slot >= 0) AND (min_slots >= 1) AND (max_slots >= min_slots) AND (advance_days >= 0) AND (lead_minutes >= 0) AND (buffer_minutes >= 0))`,
          ),
          checkExpression('services_has_a_kind_35abb59e', sql`reservable OR requestable`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'wallets',
        columns: [
          col('client_account_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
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
          col('monthly_recharge', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('wallets_recharge_not_negative_c02b40e7', sql`monthly_recharge >= 0`),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'allocations',
        constraint: 'allocations_walletId_personId_unique',
        columns: ['wallet_id', 'person_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'building_closures',
        constraint: 'building_closures_buildingId_day_unique',
        columns: ['building_id', 'day'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'building_opening_hours',
        constraint: 'building_opening_hours_buildingId_weekday_unique',
        columns: ['building_id', 'weekday'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'buildings',
        constraint: 'buildings_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'buildings',
        constraint: 'buildings_organizationId_name_unique',
        columns: ['organization_id', 'name'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'cancellation_tiers',
        constraint: 'cancellation_tiers_serviceId_hoursBefore_unique',
        columns: ['service_id', 'hours_before'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'catalog_items',
        constraint: 'catalog_items_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'catalog_items',
        constraint: 'catalog_items_serviceId_name_unique',
        columns: ['service_id', 'name'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'client_account_members',
        constraint: 'client_account_members_clientAccountId_personId_unique',
        columns: ['client_account_id', 'person_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'client_accounts',
        constraint: 'client_accounts_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'client_accounts',
        constraint: 'client_accounts_organizationId_name_unique',
        columns: ['organization_id', 'name'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'consents',
        constraint: 'consents_privacyNoticeId_personId_unique',
        columns: ['privacy_notice_id', 'person_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'floors',
        constraint: 'floors_buildingId_level_unique',
        columns: ['building_id', 'level'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'floors',
        constraint: 'floors_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'invitations',
        constraint: 'invitations_tokenHash_unique',
        columns: ['token_hash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'memberships',
        constraint: 'memberships_organizationId_personId_unique',
        columns: ['organization_id', 'person_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'organizations',
        constraint: 'organizations_slug_unique',
        columns: ['slug'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'people',
        constraint: 'people_email_unique',
        columns: ['email'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'people',
        constraint: 'people_keycloak_sub_unique',
        columns: ['keycloak_sub'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'privacy_notices',
        constraint: 'privacy_notices_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'privacy_notices',
        constraint: 'privacy_notices_organizationId_version_unique',
        columns: ['organization_id', 'version'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'push_devices',
        constraint: 'push_devices_token_unique',
        columns: ['token'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'request_items',
        constraint: 'request_items_requestId_catalogItemId_unique',
        columns: ['request_id', 'catalog_item_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'request_states',
        constraint: 'request_states_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'request_states',
        constraint: 'request_states_serviceId_position_unique',
        columns: ['service_id', 'position'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'resources',
        constraint: 'resources_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'resources',
        constraint: 'resources_serviceId_name_unique',
        columns: ['service_id', 'name'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'roles',
        constraint: 'roles_organizationId_name_unique',
        columns: ['organization_id', 'name'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'service_custom_fields',
        constraint: 'service_custom_fields_serviceId_key_unique',
        columns: ['service_id', 'key'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'service_requests',
        constraint: 'service_requests_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'services',
        constraint: 'services_buildingId_name_unique',
        columns: ['building_id', 'name'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'services',
        constraint: 'services_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'wallets',
        constraint: 'wallets_clientAccountId_unique',
        columns: ['client_account_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'wallets',
        constraint: 'wallets_id_organizationId_unique',
        columns: ['id', 'organization_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'access_requests',
        index: 'access_requests_one_pending_3434556a',
        columns: ['building_id', 'email'],
        extras: { where: sql`status = 'pending'::access_request_status`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'access_requests',
        index: 'access_requests_organization_id_status_index',
        columns: ['organization_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_records',
        index: 'audit_records_organization_id_occurred_at_index',
        columns: ['organization_id', 'occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'client_account_members',
        index: 'client_account_members_one_owner_f8cefbcc',
        columns: ['client_account_id'],
        extras: { where: sql`role = 'owner'::member_role`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'client_account_members',
        index: 'client_account_members_person_id_index',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'consents',
        index: 'consents_person_id_index',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'credit_requests',
        index: 'credit_requests_wallet_id_status_index',
        columns: ['wallet_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'data_subject_requests',
        index: 'data_subject_requests_organization_id_status_index',
        columns: ['organization_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'data_subject_requests',
        index: 'data_subject_requests_person_id_index',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'invitations',
        index: 'invitations_organization_id_email_index',
        columns: ['organization_id', 'email'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ledger_entries',
        index: 'ledger_entries_one_per_request_bf2e6ea0',
        columns: ['request_id', 'kind'],
        extras: { where: sql`request_id IS NOT NULL`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'ledger_entries',
        index: 'ledger_entries_one_per_reservation_93f5e6ea',
        columns: ['reservation_id', 'kind'],
        extras: { where: sql`reservation_id IS NOT NULL`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'ledger_entries',
        index: 'ledger_entries_one_recharge_per_period_e88dd0b3',
        columns: ['wallet_id', 'period'],
        extras: { where: sql`kind = 'recharge'::ledger_kind`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'ledger_entries',
        index: 'ledger_entries_person_id_created_at_index',
        columns: ['person_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ledger_entries',
        index: 'ledger_entries_wallet_id_created_at_index',
        columns: ['wallet_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memberships',
        index: 'memberships_person_id_index',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'message_deliveries',
        index: 'message_deliveries_message_id_index',
        columns: ['message_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'messages',
        index: 'messages_organization_id_created_at_index',
        columns: ['organization_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'messages',
        index: 'messages_person_id_index',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'news_posts',
        index: 'news_posts_organization_id_published_at_index',
        columns: ['organization_id', 'published_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'notifications',
        index: 'notifications_person_id_created_at_index',
        columns: ['person_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'push_devices',
        index: 'push_devices_person_id_index',
        columns: ['person_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'rate_limit_buckets',
        index: 'rate_limit_buckets_window_start_index',
        columns: ['window_start'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'request_events',
        index: 'request_events_request_id_occurred_at_index',
        columns: ['request_id', 'occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reservations',
        index: 'reservations_organization_id_starts_at_index',
        columns: ['organization_id', 'starts_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reservations',
        index: 'reservations_person_id_starts_at_index',
        columns: ['person_id', 'starts_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reservations',
        index: 'reservations_resource_id_starts_at_index',
        columns: ['resource_id', 'starts_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'service_requests',
        index: 'service_requests_person_id_created_at_index',
        columns: ['person_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'service_requests',
        index: 'service_requests_service_id_status_created_at_index',
        columns: ['service_id', 'status', 'created_at'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'access_requests',
        foreignKey: {
          name: 'access_requests_building_fk',
          columns: ['building_id', 'organization_id'],
          references: { schema: 'public', table: 'buildings', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'access_requests',
        foreignKey: {
          name: 'access_requests_decided_by_people_id_fk',
          columns: ['decided_by'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'access_requests',
        foreignKey: {
          name: 'access_requests_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'allocations',
        foreignKey: {
          name: 'allocations_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'allocations',
        foreignKey: {
          name: 'allocations_wallet_fk',
          columns: ['wallet_id', 'organization_id'],
          references: { schema: 'public', table: 'wallets', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'audit_records',
        foreignKey: {
          name: 'audit_records_actor_person_id_people_id_fk',
          columns: ['actor_person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'audit_records',
        foreignKey: {
          name: 'audit_records_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'building_closures',
        foreignKey: {
          name: 'building_closures_building_fk',
          columns: ['building_id', 'organization_id'],
          references: { schema: 'public', table: 'buildings', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'building_opening_hours',
        foreignKey: {
          name: 'building_opening_hours_building_fk',
          columns: ['building_id', 'organization_id'],
          references: { schema: 'public', table: 'buildings', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'buildings',
        foreignKey: {
          name: 'buildings_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'cancellation_tiers',
        foreignKey: {
          name: 'cancellation_tiers_service_fk',
          columns: ['service_id', 'organization_id'],
          references: { schema: 'public', table: 'services', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'catalog_items',
        foreignKey: {
          name: 'catalog_items_service_fk',
          columns: ['service_id', 'organization_id'],
          references: { schema: 'public', table: 'services', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'client_account_buildings',
        foreignKey: {
          name: 'client_account_buildings_account_fk',
          columns: ['client_account_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'client_accounts',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'client_account_buildings',
        foreignKey: {
          name: 'client_account_buildings_building_fk',
          columns: ['building_id', 'organization_id'],
          references: { schema: 'public', table: 'buildings', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'client_account_members',
        foreignKey: {
          name: 'client_account_members_account_fk',
          columns: ['client_account_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'client_accounts',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'client_account_members',
        foreignKey: {
          name: 'client_account_members_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'client_accounts',
        foreignKey: {
          name: 'client_accounts_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'consents',
        foreignKey: {
          name: 'consents_notice_fk',
          columns: ['privacy_notice_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'privacy_notices',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'consents',
        foreignKey: {
          name: 'consents_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'credit_requests',
        foreignKey: {
          name: 'credit_requests_decided_by_people_id_fk',
          columns: ['decided_by'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'credit_requests',
        foreignKey: {
          name: 'credit_requests_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'credit_requests',
        foreignKey: {
          name: 'credit_requests_wallet_fk',
          columns: ['wallet_id', 'organization_id'],
          references: { schema: 'public', table: 'wallets', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'data_subject_requests',
        foreignKey: {
          name: 'data_subject_requests_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'data_subject_requests',
        foreignKey: {
          name: 'data_subject_requests_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'data_subject_requests',
        foreignKey: {
          name: 'data_subject_requests_resolved_by_people_id_fk',
          columns: ['resolved_by'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'floors',
        foreignKey: {
          name: 'floors_building_fk',
          columns: ['building_id', 'organization_id'],
          references: { schema: 'public', table: 'buildings', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'fulfillment_team_members',
        foreignKey: {
          name: 'fulfillment_team_members_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'fulfillment_team_members',
        foreignKey: {
          name: 'fulfillment_team_service_fk',
          columns: ['service_id', 'organization_id'],
          references: { schema: 'public', table: 'services', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'invitations',
        foreignKey: {
          name: 'invitations_client_account_fk',
          columns: ['client_account_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'client_accounts',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'invitations',
        foreignKey: {
          name: 'invitations_invited_by_people_id_fk',
          columns: ['invited_by'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'invitations',
        foreignKey: {
          name: 'invitations_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'invitations',
        foreignKey: {
          name: 'invitations_role_id_roles_id_fk',
          columns: ['role_id'],
          references: { schema: 'public', table: 'roles', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ledger_entries',
        foreignKey: {
          name: 'ledger_entries_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ledger_entries',
        foreignKey: {
          name: 'ledger_entries_request_id_service_requests_id_fk',
          columns: ['request_id'],
          references: { schema: 'public', table: 'service_requests', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ledger_entries',
        foreignKey: {
          name: 'ledger_entries_reservation_id_reservations_id_fk',
          columns: ['reservation_id'],
          references: { schema: 'public', table: 'reservations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ledger_entries',
        foreignKey: {
          name: 'ledger_entries_wallet_fk',
          columns: ['wallet_id', 'organization_id'],
          references: { schema: 'public', table: 'wallets', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'memberships',
        foreignKey: {
          name: 'memberships_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'memberships',
        foreignKey: {
          name: 'memberships_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'memberships',
        foreignKey: {
          name: 'memberships_role_id_roles_id_fk',
          columns: ['role_id'],
          references: { schema: 'public', table: 'roles', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'message_deliveries',
        foreignKey: {
          name: 'message_deliveries_message_id_messages_id_fk',
          columns: ['message_id'],
          references: { schema: 'public', table: 'messages', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'messages',
        foreignKey: {
          name: 'messages_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'messages',
        foreignKey: {
          name: 'messages_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'news_posts',
        foreignKey: {
          name: 'news_posts_building_fk',
          columns: ['building_id', 'organization_id'],
          references: { schema: 'public', table: 'buildings', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'news_posts',
        foreignKey: {
          name: 'news_posts_created_by_people_id_fk',
          columns: ['created_by'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'news_posts',
        foreignKey: {
          name: 'news_posts_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'notification_preferences',
        foreignKey: {
          name: 'notification_preferences_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'notifications',
        foreignKey: {
          name: 'notifications_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'notifications',
        foreignKey: {
          name: 'notifications_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'privacy_notices',
        foreignKey: {
          name: 'privacy_notices_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'privacy_notices',
        foreignKey: {
          name: 'privacy_notices_published_by_people_id_fk',
          columns: ['published_by'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'push_devices',
        foreignKey: {
          name: 'push_devices_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'request_events',
        foreignKey: {
          name: 'request_events_actor_id_people_id_fk',
          columns: ['actor_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'request_events',
        foreignKey: {
          name: 'request_events_request_fk',
          columns: ['request_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'service_requests',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'request_items',
        foreignKey: {
          name: 'request_items_item_fk',
          columns: ['catalog_item_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'catalog_items',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'request_items',
        foreignKey: {
          name: 'request_items_request_fk',
          columns: ['request_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'service_requests',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'request_states',
        foreignKey: {
          name: 'request_states_service_fk',
          columns: ['service_id', 'organization_id'],
          references: { schema: 'public', table: 'services', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reservations',
        foreignKey: {
          name: 'reservations_account_fk',
          columns: ['client_account_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'client_accounts',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reservations',
        foreignKey: {
          name: 'reservations_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reservations',
        foreignKey: {
          name: 'reservations_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reservations',
        foreignKey: {
          name: 'reservations_resource_fk',
          columns: ['resource_id', 'organization_id'],
          references: { schema: 'public', table: 'resources', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reservations',
        foreignKey: {
          name: 'reservations_service_fk',
          columns: ['service_id', 'organization_id'],
          references: { schema: 'public', table: 'services', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'resources',
        foreignKey: {
          name: 'resources_service_fk',
          columns: ['service_id', 'organization_id'],
          references: { schema: 'public', table: 'services', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'retention_policies',
        foreignKey: {
          name: 'retention_policies_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'roles',
        foreignKey: {
          name: 'roles_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'service_custom_fields',
        foreignKey: {
          name: 'service_custom_fields_service_fk',
          columns: ['service_id', 'organization_id'],
          references: { schema: 'public', table: 'services', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'service_requests',
        foreignKey: {
          name: 'service_requests_account_fk',
          columns: ['client_account_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'client_accounts',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'service_requests',
        foreignKey: {
          name: 'service_requests_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'service_requests',
        foreignKey: {
          name: 'service_requests_person_id_people_id_fk',
          columns: ['person_id'],
          references: { schema: 'public', table: 'people', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'service_requests',
        foreignKey: {
          name: 'service_requests_service_fk',
          columns: ['service_id', 'organization_id'],
          references: { schema: 'public', table: 'services', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'service_requests',
        foreignKey: {
          name: 'service_requests_state_fk',
          columns: ['state_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'request_states',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'services',
        foreignKey: {
          name: 'services_building_fk',
          columns: ['building_id', 'organization_id'],
          references: { schema: 'public', table: 'buildings', columns: ['id', 'organization_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'services',
        foreignKey: {
          name: 'services_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'wallets',
        foreignKey: {
          name: 'wallets_account_fk',
          columns: ['client_account_id', 'organization_id'],
          references: {
            schema: 'public',
            table: 'client_accounts',
            columns: ['id', 'organization_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'wallets',
        foreignKey: {
          name: 'wallets_organization_id_organizations_id_fk',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
        },
      }),
      // Written by hand: see custom.sql.
      rawSql({
        id: 'tower.custom',
        label: 'Append-only triggers and the overlap constraint',
        operationClass: 'additive',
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

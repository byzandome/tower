// The values of the enumerated columns, in the order of the database, with their types.
// The Prisma schema holds the same lists as native enums; these arrays are what routes validate against.

export const ACCESS_REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;
export type AccessRequestStatus = (typeof ACCESS_REQUEST_STATUSES)[number];

export const AUDIT_ACTOR_KINDS = ["person", "platform", "system", "anonymous"] as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];

export const RESERVATION_STATUSES = ["confirmed", "cancelled"] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const CUSTOM_FIELD_TYPES = ["text", "number", "boolean", "select"] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export const DATA_SUBJECT_REQUEST_TYPES = [
  "access",
  "export",
  "correction",
  "deletion",
  "objection",
  "restriction",
] as const;
export type DataSubjectRequestType = (typeof DATA_SUBJECT_REQUEST_TYPES)[number];

export const DATA_SUBJECT_REQUEST_STATUSES = ["pending", "completed", "rejected"] as const;
export type DataSubjectRequestStatus = (typeof DATA_SUBJECT_REQUEST_STATUSES)[number];

export const PUSH_PLATFORMS = ["ios", "android"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export const MESSAGE_CHANNELS = ["email", "push", "inbox"] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const DELIVERY_STATUSES = ["sent", "failed", "skipped"] as const;

export const REQUEST_STATUSES = ["open", "delivered", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const BUILDING_TYPES = ["office", "residential"] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];

export const CLIENT_ACCOUNT_KINDS = ["company", "residential_unit"] as const;
export type ClientAccountKind = (typeof CLIENT_ACCOUNT_KINDS)[number];

export const MEMBER_ROLES = ["owner", "member"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const UNIT_KINDS = ["home", "office", "retail", "parking", "storage"] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];

/** Worked out from the days of a Lease, not stored. */
export const LEASE_STATES = ["upcoming", "in_force", "ended"] as const;
export type LeaseState = (typeof LEASE_STATES)[number];

export const LEASE_KINDS = ["primary_home", "seasonal", "commercial", "other"] as const;
export type LeaseKind = (typeof LEASE_KINDS)[number];

export const EXPENSE_KINDS = [
  "community_fee",
  "property_tax",
  "insurance",
  "electricity",
  "water",
  "gas",
  "repair",
  "other",
] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];

export const METER_KINDS = ["electricity", "water"] as const;
export type MeterKind = (typeof METER_KINDS)[number];

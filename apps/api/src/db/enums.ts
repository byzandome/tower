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
] as const;
export type DataSubjectRequestType = (typeof DATA_SUBJECT_REQUEST_TYPES)[number];

export const DATA_SUBJECT_REQUEST_STATUSES = ["pending", "completed", "rejected"] as const;
export type DataSubjectRequestStatus = (typeof DATA_SUBJECT_REQUEST_STATUSES)[number];

export const PUSH_PLATFORMS = ["ios", "android"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export const LEDGER_KINDS = [
  "adjustment",
  "recharge",
  "reservation",
  "refund",
  "request",
  "request_refund",
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const CREDIT_REQUEST_STATUSES = ["pending", "approved", "rejected"] as const;
export type CreditRequestStatus = (typeof CREDIT_REQUEST_STATUSES)[number];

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

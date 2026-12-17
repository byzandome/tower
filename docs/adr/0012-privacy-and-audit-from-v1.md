# Privacy compliance and auditing are built into v1

Tower holds personal data, balances and access records, so v1 includes versioned **Privacy Notices** with recorded **Consent**, **Data Subject Request** handling (access, export, deletion or anonymisation that preserves the ledger), per-**Organization** retention with scheduled purges, and immutable **Audit Records**. The target is LFPDPPP and GDPR. Card data is never stored; only payment-provider tokens are.

## Consequences

- Deleting a **Person** anonymises them instead of removing rows the ledger depends on.
- Support access by the platform super-admin is itself audited.
- **Audit Records** are append-only in the database itself: a trigger rejects update, delete and truncate, so no code path or direct SQL can rewrite them. They store references and codes, never personal data, and are written in the same transaction as the action they describe. Retention purges will need an explicit, audited exception to this rule.
- **Privacy Notices** and **Consents** are append-only in the database as well (same kind of trigger). Each Organization publishes its own numbered versions, and a Consent points at the exact version accepted. Withdrawing consent is handled as a **Data Subject Request**, not by editing a Consent.

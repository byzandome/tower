# Privacy compliance and auditing are built into v1

Tower holds personal data, balances and access records, so v1 includes versioned **Privacy Notices** with recorded **Consent**, **Data Subject Request** handling (access, export, deletion or anonymisation that preserves the ledger), per-**Organization** retention with scheduled purges, and immutable **Audit Records**. The target is LFPDPPP and GDPR. Card data is never stored; only payment-provider tokens are.

## Consequences

- Deleting a **Person** anonymises them instead of removing rows the ledger depends on.
- Support access by the platform super-admin is itself audited.

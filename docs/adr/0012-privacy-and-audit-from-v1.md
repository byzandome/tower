# Privacy compliance and auditing are built into v1

Tower holds personal data, leases and access records, so v1 includes versioned **Privacy Notices** with recorded **Consent**, **Data Subject Request** handling (access, export, deletion or anonymisation that preserves what others depend on), per-**Organization** retention with scheduled purges, and immutable **Audit Records**. The target is LFPDPPP and GDPR. Card data is never stored; only payment-provider tokens are.

## Consequences

- Deleting a **Person** anonymises them instead of removing rows that **Reservations**, **Requests** and **Leases** depend on.
- Support access by the platform super-admin is itself audited.
- **Audit Records** are append-only in the database itself: a trigger rejects update, delete and truncate, so no code path or direct SQL can rewrite them. They store references and codes, never personal data, and are written in the same transaction as the action they describe. The retention purge is that exception, kept as narrow as the database can make it: a `DELETE` is allowed only inside a transaction that sets `tower.audit_purge`, only for records older than 12 months, and never an update or truncate. Each run writes a `retention.ran` record with the counts.
- **Privacy Notices** and **Consents** are append-only in the database as well (same kind of trigger). Each Organization publishes its own numbered versions, and a Consent points at the exact version accepted. Withdrawing consent is handled as a **Data Subject Request**, not by editing a Consent.
- **Retention** is a per-**Organization** policy with defaults (notifications and the message log 180 days, decided access requests 365, used or expired invitations 90, reservation and request details 24 months, Audit Records forever). A daily job erases what has expired: it deletes inbox notifications, decided access requests and spent invitations, and clears the free-form details (plates, notes) of old **Reservations** and **Requests** while keeping the rows. **Leases** are never purged. Administrators can dry-run the purge first.

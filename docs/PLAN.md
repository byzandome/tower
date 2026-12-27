# Tower: phased plan

Planning only. No code is carried over from the system Tower recreates; its behaviour was studied and is re-specified here, not ported. Terms are defined in [GLOSSARY.md](../GLOSSARY.md) and decisions in [docs/adr](./adr).

## Target layout

```
apps/api        Bun, REST/OpenAPI, Keycloak access tokens, pg-boss
apps/shell      Bun, sign-in and routing in front of web and admin (ADR 0020)
apps/web        Next.js, client-facing
apps/admin      Next.js, administrators and staff (responsive)
apps/ios        SwiftUI + TCA, iOS 18+
apps/android    Jetpack Compose + MVI, API 29+
packages/       contracts (OpenAPI + generated TS client), design-tokens, i18n catalog, zone (shared by web and admin), config
```

Local development: Docker Compose (postgres, mailpit, Keycloak with the realm of `infra/keycloak`, S3-compatible storage via RustFS, since MinIO no longer publishes images) driven by mise tasks. Production deployment is undecided (possibly AWS Amplify for the Next.js apps); it must not leak into the code.

## Phases

### Phase 0: foundations
- Monorepo skeleton: mise, Bun (packages, runtime, tests, lint, format, types), Turborepo, CI; Testcontainers for the API tests (ADR 0016).
- `LICENSE` (PolyForm Noncommercial 1.0.0) and a README that states it is source-available.
- Prisma schema baseline, SQL migrations, seeds with demo data (ADR 0017).
- Pipelines for OpenAPI client generation, design tokens and i18n catalog, with drift checks.
- Commit and release workflow (squash-merge only, so the pull request title becomes the commit on `main`):
  - Validate pull request titles, and local commits, as Conventional Commits with the app as scope (`feat(api): ...`, `fix(ios): ...`).
  - Version and tag each app independently from its commits. Release Please in manifest mode is chosen because it works per path and per component, and can bump non-npm files such as the Xcode and Gradle version settings. Changesets was the alternative.
- Repository security through `gh secure` (branch protection, vulnerability reporting, secret scanning, Dependabot, code scanning). Re-run it when the first TypeScript, Swift and Kotlin code exists, so CodeQL covers the languages.
- Validate Tailwind class sorting under `bun fmt` once the Next.js apps exist.

### Phase 1: core (v1)
1. **Identity and organizations**: Keycloak (ADR 0018), **Invitations**, **Access Requests**, **Roles** with editable permissions, **Consent** and **Privacy Notices**, **Audit Records**.
2. **Structure**: **Organizations**, **Buildings** (type, time zone, hours, closures), **Floors**, **Client Accounts** and **Members**.
3. **Catalog**: **Services**, **Resources**, **Catalog Items** with stock and scheduled reset, **Cancellation Policies**, custom fields.
4. **Booking**: **Reservations** with the overlap guarantee, **Access Passes**, reception validation in admin.
5. **Credits**: **Wallets**, **Ledger Entries**, **Allocations**, **Credit Requests**, scheduled recharge.
6. **Requests**: states per service, **Fulfillment Team** queues in real time (SSE).
7. **Content and notifications**: **News Posts**, email, push through a `PushProvider` port.
8. **Reports**: dashboard (occupancy, consumption) plus four reports with CSV export: reservations, credit consumption, requests (food and valet), audit.
9. **Data subject rights and retention**: **Data Subject Request** flows, retention purges.
10. **Clients**: `apps/shell` (sign-in, done), `apps/web` and `apps/admin` for all of the above (so far only sign-in and accepting an Invitation); `apps/ios` (client features) once the API is stable.

### Phase 2
- `apps/android` (client features), against the stable API and validated iOS design.
- **Vouchers**, sales and voucher reports.
- Online payments behind a `PaymentProvider` port (Stripe first), card storage by token only, optional monthly billing.
- Door integrations with per-building API keys.

### Later, not committed
- Native staff app if the responsive admin is not enough.
- Reconsider Exact for mobile if its documentation covers the gaps listed in ADR 0010.
- Additional payment providers.

## Open items

| Item | Status |
|---|---|
| Production deployment target | Undecided (agnostic; Amplify considered, API/pg-boss/SSE do not fit Amplify Hosting) |
| oxfmt with Tailwind | Unverified; check in phase 0 |
| Minimum OS versions (iOS 18, API 29) | Check real user distribution before freezing |
| TCA on iOS | Accepted dependency; learning curve |
| Firebase credentials file committed in the previous system's backend | Rotate if real; never copy anything from it into Tower |

## Behaviour carried over from the original (to re-specify, not port)

- Reservation cost is `(duration / minimum slot) * cost` credits; credits are held while a reservation is pending and consumed when it starts.
- Reminders before a reservation starts (15 min) and ends (10 min).
- Monthly credit recharge and daily menu stock reset, both in the building's time zone.
- Request lifecycle requested, accepted, delivered for food and valet.
- Reports: credits, extra credits, food, requests, valet, reservations, sales, courtesies.

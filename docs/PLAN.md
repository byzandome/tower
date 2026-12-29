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

Local development: Docker Compose (postgres, mailpit, Keycloak with the realm of `infra/keycloak`) driven by mise tasks. Production deployment is undecided (possibly AWS Amplify for the Next.js apps); it must not leak into the code.

## Phases

### Phase 0: foundations
- Monorepo skeleton: mise, Bun (packages, runtime, tests, lint, format, types), Turborepo, CI; Testcontainers for the API tests (ADR 0016).
- `LICENSE` (PolyForm Noncommercial 1.0.0) and a README that states it is source-available.
- Prisma schema baseline, SQL migrations (ADR 0017).
- Pipelines for OpenAPI client generation, design tokens and i18n catalog, with drift checks.
- Commit and release workflow (squash-merge only, so the pull request title becomes the commit on `main`):
  - Validate pull request titles, and local commits, as Conventional Commits with the app as scope (`feat(api): ...`, `fix(ios): ...`).
  - Version and tag each app independently from its commits. Release Please in manifest mode is chosen because it works per path and per component, and can bump non-npm files such as the Xcode and Gradle version settings. Changesets was the alternative.
- Repository security through `gh secure` (branch protection, vulnerability reporting, secret scanning, Dependabot, code scanning). Re-run it when the first TypeScript, Swift and Kotlin code exists, so CodeQL covers the languages.
- Validate Tailwind class sorting under `bun fmt` once the Next.js apps exist.

### Phase 1: core (v1)
1. **Identity and organizations**: Keycloak (ADR 0018), **Invitations**, **Access Requests**, **Roles** with editable permissions, **Consent** and **Privacy Notices**, **Audit Records**.
2. **Structure**: **Organizations**, **Buildings** (type, time zone, hours, closures), **Floors**, **Client Accounts** and **Members**, **Units** with their **Unit Owner**, and **Leases** (ADR 0022).
3. **Catalog**: **Services**, **Resources**, **Catalog Items** with stock and scheduled reset, **Cancellation Policies**, custom fields.
4. **Booking**: **Reservations** with the overlap guarantee, **Access Passes**, reception validation in admin. Members reserve and cancel in `apps/web`; Staff manage **Reservable Services**, their **Resources**, opening hours and closures, and see and cancel **Reservations** in `apps/admin`. Still without screens: **Cancellation Policies**, custom fields, **Access Passes** and reception validation.
5. **Prices**: euros on **Services** and **Catalog Items**, zero by default, and the **Charges** report (ADR 0021).
6. **Requests**: states per service, **Fulfillment Team** queues in real time (SSE).
7. **Content and notifications**: **News Posts**, email, push through a `PushProvider` port.
8. **Reports**: dashboard (occupancy, charges) plus four reports with CSV export: reservations, charges, requests (food and valet), audit.
9. **Data subject rights and retention**: **Data Subject Request** flows, retention purges.
Each **Person** has an account page in `apps/web` for their sign-in and their data rights, and Staff answer requests and publish **Privacy Notices** in `apps/admin` (ADR 0027). Still open: telling Staff by email that a request arrived.
10. **Clients**: `apps/shell` (sign-in, done), `apps/web` and `apps/admin` for all of the above (so far accepting an Invitation, residential leasing and **Reservations**); `apps/ios` (client features) once the API is stable.

### Residential leasing (Spain)

For a real-estate company that leases most of its homes and has sold some, and for the owners of those. Each step includes its screens in `apps/admin` (Staff) and `apps/web` (owners and lessees). `apps/admin` is a management application: a summary of what needs attention, and tables of Buildings, Units, Leases and Expenses that PostgreSQL filters and sorts, with selection, configurable columns and changes in place (ADR 0024). `apps/web` keeps one page per Unit or Lease.

1. **Units, Unit Owners and Leases**: done, API and screens.
2. **Documents and import**: the signed contract and other papers on a **Lease**, and loading Units, owners and leases from CSV.
3. **Expenses and Invoices, recorded only**: done, API and screens (ADR 0023). Tower issues nothing and collects nothing.
4. **Meters**: whoever owns or leases the Unit uploads the hourly electricity file of Datadis or their distributor, or types readings of electricity and water, and enters their tariff to estimate next month's bill. Done, API and screens (ADR 0025). Still open: connecting to Datadis without files, regulated hourly prices (PVPC), and sharing consumption with someone.
5. **Rent**: monthly receipts from each Lease, the yearly update, reminders, collection by SEPA direct debit or card, and issuing invoices. Before issuing any, settle what Verifactu and mandatory e-invoicing require, and from when, with a tax adviser.

### Phase 2
- `apps/android` (client features), against the stable API and validated iOS design.
- **Vouchers**, sales and voucher reports.
- Online payments in euros for paid **Services**, behind a `PaymentProvider` port (Stripe first), card storage by token only, optional monthly billing. Rent uses the same port.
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

- Reservation cost is `(duration / minimum slot) * price`, in euros.
- Reminders before a reservation starts (15 min) and ends (10 min).
- Daily menu stock reset, in the building's time zone.
- Request lifecycle requested, accepted, delivered for food and valet.
- Reports: charges, food, requests, valet, reservations, sales, courtesies.

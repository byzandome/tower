# Transactional email goes through a Mailer port: SMTP locally, Resend in production

Invitations, verification, password reset and magic links all send email. The API depends on a `Mailer` port, never on a provider. Locally the adapter is SMTP to Mailpit; in production it is Resend, selected when `RESEND_API_KEY` is set. The Resend adapter calls its HTTP API with `fetch`, so no SDK is added.

## Consequences

- Changing provider means writing one adapter, not touching features.
- Tests inject a recorder, so no test sends real mail.
- Production needs a verified sending domain in Resend before invitations can reach anyone.
- Emails are HTML built with React Email (`apps/api/src/mail/template.tsx`) plus a plain-text version. Colors and sizes come from `packages/design-tokens`, the words from `packages/i18n`.
- Keycloak sends the verification and password reset emails. Its `tower` email theme takes the same layout, generated from the template by `bun run emails:generate`.

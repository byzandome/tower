# Transactional email goes through a Mailer port: SMTP locally, Resend in production

Invitations, verification, password reset and magic links all send email. The API depends on a `Mailer` port, never on a provider. Locally the adapter is SMTP to Mailpit; in production it is Resend, selected when `RESEND_API_KEY` is set. The Resend adapter calls its HTTP API with `fetch`, so no SDK is added.

## Consequences

- Changing provider means writing one adapter, not touching features.
- Tests inject a recorder, so no test sends real mail.
- Production needs a verified sending domain in Resend before invitations can reach anyone.

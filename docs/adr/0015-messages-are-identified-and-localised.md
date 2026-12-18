# Messages are identified, carry data, and are written in the reader's language

Every email, push and inbox item Tower sends to a **Person** was English prose built where it was sent, with no way to tell which message it was. A message is now a **kind** plus a small JSON of critical data, and the text is written from the shared catalog (`packages/i18n`, es and en) in the language of whoever reads it.

## Decision

- **Identified.** Each message has an id, recorded in `messages` with its kind, language, organization, person and `data` (ids and short values as strings). The inbox item reuses the id, the push carries `messageId`, `kind` and `data`, and the email carries `X-Tower-Message-Id` and `X-Tower-Kind` headers and a `Ref:` line, so support can find the record from any of them. `message_deliveries` says what happened per channel (`sent`, `failed`, `skipped`).
- **Data, not prose.** The log never holds the address, the rendered text or a token: a sign-in link or an invitation link exists only in the email body. News posts carry their own title and excerpt in `data`, because that text is written by the organization and is not translated.
- **One language, synced.** The language of the account (`people.locale`) is the source of truth. Apps adopt `locale` from `GET /me` at sign-in and write changes back with `PUT /me/locale`, so the app, the emails and the inbox agree. Each push device also reports the language its app shows (`PUT /me/devices`), and a push is written in the device's language, so it matches the screen even for a moment of disagreement.
- **Inbox written when read.** Inbox items keep only kind and data; their title and body are rendered on every read in the reader's current language, so changing language rewrites old items.
- **No account yet.** An invitation to an address with no **Person** is written in the **Organization**'s default language (`organizations.default_locale`, set by the platform command or `PUT organizations/:id/locale`); if the address already belongs to a **Person**, their language wins.
- **Retention.** The log is kept `messages_days` (180 by default, per organization); messages of no organization follow the default.

## Consequences

- A new kind needs `mail.<kind>.subject/body` or `notification.<kind>.title/body` in both languages; a test fails if one is missing.
- Dates in notifications are shown in UTC until messages carry the **Building**'s time zone.
- Transactional emails (sign-in, invitations) fail the request when the mail cannot be sent, after recording the failure; notifications never fail the action that caused them.

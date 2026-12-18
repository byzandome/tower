# Credits are an immutable ledger over a Client Account wallet

The original kept mutable counters (`balance`, `standby`, `usedMonth`) updated by a cron, and each person had their own balance. In Tower, a **Client Account** has a **Wallet** whose balance is the sum of **Ledger Entries**; **Members** hold an **Allocation**, and **Credit Requests** move **Credits** between them. Recharge schedule, cancellation refunds and approval rules are configurable per **Organization** and **Service**. Credits are not a currency.

## Considered Options

- Individual balances as before: simpler to port, but owners cannot pool or limit spend.
- A shared wallet with no per-member limits: simplest, but gives the **Account Owner** no control.

## Consequences

- Online payments (Stripe behind a `PaymentProvider` port) are deferred to phase 2; in v1 administrators assign **Credits** and billing happens outside Tower.
- Entries are append-only (a trigger rejects `UPDATE`, `DELETE` and `TRUNCATE`), and a unique index allows one charge and one refund per **Reservation**, so a retry cannot move **Credits** twice.
- Booking charges the **Wallet** inside the reservation transaction after locking the **Wallet** row, so concurrent bookings cannot overspend; a refused charge (HTTP 402) rolls the reservation back.
- A **Member** with no **Allocation** is limited only by the balance. An **Allocation** is a monthly limit; an approved **Credit Request** raises it for that month. The **Account Owner** is never limited.
- Months are calendar months in UTC, because a **Wallet** spans **Buildings** that may sit in different time zones. The monthly recharge is added the first time the **Wallet** is used in a month, once per month, with no catch-up for months nobody used it.

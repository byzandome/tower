# Credits are an immutable ledger over a Client Account wallet

The original kept mutable counters (`balance`, `standby`, `usedMonth`) updated by a cron, and each person had their own balance. In Tower, a **Client Account** has a **Wallet** whose balance is the sum of **Ledger Entries**; **Members** hold an **Allocation**, and **Credit Requests** move **Credits** between them. Recharge schedule, cancellation refunds and approval rules are configurable per **Organization** and **Service**. Credits are not a currency.

## Considered Options

- Individual balances as before: simpler to port, but owners cannot pool or limit spend.
- A shared wallet with no per-member limits: simplest, but gives the **Account Owner** no control.

## Consequences

- Online payments (Stripe behind a `PaymentProvider` port) are deferred to phase 2; in v1 administrators assign **Credits** and billing happens outside Tower.

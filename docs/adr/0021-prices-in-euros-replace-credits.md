# Prices in euros replace credits

Tower charged in **Credits**, an internal unit held in a **Wallet** per **Client Account** with an immutable ledger, monthly recharges and limits per **Member**. That only pays off in very large commercial buildings. Offices with paid amenities want to see euros, and residential buildings reserve their common areas without paying. So credits are gone: a **Service** or **Catalog Item** may have a **Price** in euros, zero by default, and a **Reservation** or **Request** records what it cost.

## Considered Options

- Credits over an immutable ledger: we did this (it was ADR 0008), and dropped it. It asked everyone to learn a second currency, and selling credits would have meant prepaid balances to refund when someone moves out.
- Both, chosen per **Organization**: two ways to pay in every client, for a need nobody has yet.

## Consequences

- Amounts are whole euro cents (`price_cents`, `cost_cents`). There is one currency and no column for it; adding another needs a migration.
- Tower does not collect yet. `reports/charges.csv` says what each account owes, to be invoiced outside, until payments arrive behind a `PaymentProvider` port (see the plan).
- Nothing limits what a **Member** spends any more: there is no balance and no limit per person. If an office needs one, it will be a limit in euros.
- The migration deletes wallets, ledger entries, allocations and credit requests, with the credit cost of past **Reservations** and **Requests**. Credits had no rate in euros, so existing **Services** and **Catalog Items** become free until someone sets their price.

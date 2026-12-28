# Units have owners, and whoever owns a Unit leases it

The model is a real-estate company that owns residential buildings in Spain, leases most homes and has sold some, whose owners may lease them too. A **Unit** therefore belongs to a **Client Account** or, by default, to the **Organization**, and only its owner can lease it: **Staff** with `leases.manage` for the Organization's Units, the **Account Owner** for a sold one.

## Considered Options

- Make the **Client Account** the home itself, as its kind `residential_unit` suggests: then an owner and their lessee would share one account, and its history would pass to whoever moves in next.
- Let **Staff** manage every **Lease**: simpler, but it shows the Organization what a private owner charges.

## Consequences

- **Staff** see nothing of the Leases of a sold Unit, not even that there is one: the API hides them, the new account is named after the lessee without the Unit, and its audit entries carry no details. They still see that account in the list and in its **Reservations**, because they serve it.
- On either side only the **Account Owner** sees a Lease, not every **Member**: a company's employees do not see its rent.
- **Staff** choose the first Account Owner of an account, and from then on only that owner can hand it over to another **Member**; otherwise Staff could make themselves the owner and read what is private. For the same reason they cannot choose the owner of an account that leased from a private owner: its landlord invites them. The price is that an account whose owner is gone cannot be recovered from Tower.
- PostgreSQL allows one Lease per Unit at a time (`EXCLUDE` over `starts_on` and `ended_on`). Leasing a home room by room needs one Unit per room.
- `ends_on` is the agreed end and changes nothing by itself, since a lease of a home usually renews itself. `ended_on` is the real last day.
- Selling a Unit moves its Lease in force to the new owner. Leases that already ended stay with the old one.
- Owning or leasing gives the account access to the Building's services, from the moment it is recorded. Access goes with the sale, or the day after a Lease ends, unless the account still has another Unit there. A company that should keep it is linked again by hand. Reservations already made are not cancelled.
- A new **Lessee** or buyer gets their own Client Account and an **Invitation** that makes them its Account Owner. A private owner can only reuse accounts that already leased from them, so they cannot browse who else is in the building.
- The retention job does not purge Leases.

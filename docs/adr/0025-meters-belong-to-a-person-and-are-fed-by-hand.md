# Meters belong to a person, and are fed by hand

A **Meter** belongs to the **Person** who added it, not to their **Client Account**, the **Unit** or the **Organization**. Hourly electricity says when someone is at home, and an account can be handed over to another **Member** (ADR 0022), who would then read it. Data comes from the CSV of hourly consumption that Datadis and the distributors give to each customer, or from **Readings**. Tower does not connect to Datadis yet.

## Considered Options

- Meters of the Client Account, like **Leases** and **Expenses**: rejected for the reason above.
- Asking for the person's Datadis user and password: Tower would keep the key to everything Datadis holds about them.
- A Datadis account of Tower that each holder authorises: the right way to connect, and the next step. It needs a company to register that account, and proof that whoever connects is the holder. With only the tax number and the CUPS, a landlord, who often knows both, could read the consumption of their lessee.
- Water: there is no common service, only the website of each supplier.

## Consequences

- Only an Account Owner of the account that owns the Unit, or has a Lease of it that has not ended, can add a Meter. Whoever leaves keeps theirs and can delete it.
- No permission gives access to Meters, no **Audit Record** mentions them, and no report includes them. The file of a **Data Subject Request**, which Staff produce, says that a Meter exists but not its consumption: the Person downloads that alone. Erasing a Person deletes their Meters.
- Tower does not keep the CUPS or the holder's name. A file with several supplies is refused.
- There is no official format of the CSV, so columns are found by their headers. It was written from published descriptions and has not been tried with a real download.
- Only complete days are kept. A day uploaded again replaces the earlier one, and hours win over Readings.
- The estimate takes the same month a year ago when 90 % of its days are known, otherwise the last 60 days with at least 7 of data, and always says which.
- Three prices by time of day need the hours. The periods, the national holidays and the electricity tax are constants in `consumption.ts`, checked in December 2026: a change in the law is a change there. VAT is part of the Tariff.
- Water prices that rise by blocks are entered as one average price.

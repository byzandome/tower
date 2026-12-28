# Expenses stay with who recorded them, and their files live in PostgreSQL

An **Expense** and the **Invoice** behind it are one record, because Tower only keeps what suppliers issued. It belongs to whoever owned the **Unit** when it was recorded, with the rule of ADR 0022: **Staff** record those of the **Organization** (`expenses.manage`), and the **Account Owner** those of a sold Unit. The PDF or photo is a row in `expense_documents`.

## Considered Options

- Expenses and Invoices as two entities: right once Tower issues invoices, but today every form would ask for the same things twice. Issued invoices will be another table, with their own numbering and rules.
- Object storage (S3 or compatible) for the files: cheaper per gigabyte, but one more service to run, secure and back up, for files of a few hundred kilobytes. In PostgreSQL the file is deleted with its Expense and is in the same backup. Only `ExpensesService` reads the table, so moving it later is one change.

## Consequences

- **Staff** see nothing of the Expenses of a sold Unit: not in lists, the CSV or the file, and the audit entry carries no details.
- A sale does not move Expenses, unlike the Lease in force: the new owner does not see what the old one paid.
- An Expense of a whole Building has no Unit and is always the Organization's.
- Naming a **Lease** passes the Expense on to its **Lessee**, who then sees it with its file. Whether the contract allows it is for the landlord to know. Only the owner says whether it is paid.
- Files are PDF, JPEG or PNG of up to 10 MB, the limit of the shell. The API looks at the bytes, not at the declared type, and always serves them as a download.
- The database grows with the files. Around tens of gigabytes, backups become slow and object storage is worth it.
- The retention job does not purge Expenses.

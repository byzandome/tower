# Tables are filtered by PostgreSQL and driven by TanStack

The tables of administration (`/admin`) must select rows to act on several at once, hide, move and resize columns, change cells in place and scroll through thousands of rows. TanStack Table keeps the selection and the columns, and TanStack Virtual draws only the rows in sight. PostgreSQL still filters, sorts and adds up, through the read-only module `apps/api/src/portfolio`.

## Considered Options

- Our own HTML table rendered on the server, with links for the order and the pages: what there was first, and enough only while nothing happened inside the table.
- Filtering and sorting in the browser with TanStack too: it would need every row there, and the totals of what is found would be wrong until they all came.
- A grid with its own design, such as AG Grid: more than needed, and it would not look like Tower.

## Consequences

- Filters, order and what is open stay in the address, so a view can be shared. How someone leaves the columns stays in their browser.
- The first rows come with the page. The rest come from the API by `offset` and `limit`, up to 1,000 at a time.
- A selection lasts while the filters do, so nobody acts on rows they no longer see.
- Acting on several rows is one call that changes all of them or none, with an audit entry for each. **Staff** can only do it with the Expenses of the **Organization**, never with those of a sold **Unit**.
- Only Expenses can be selected and changed in the table. The rent and the dates of a **Lease** are the terms of a contract and keep their own form.

# The person downloads what staff may not see

**Staff** answer a **Data Subject Request** with a file, but the **Organization** may not see the **Leases** and **Expenses** of a sold **Unit** (ADR 0022, ADR 0023) nor any **Meter** (ADR 0025). That file therefore leaves them out, and `GET /me/data` gives each **Person** what Tower holds about them, private parts included, whenever they want and without a request.

## Considered Options

- One file with everything, produced by Staff: complete, but asking for your data would show it to the one who must not have it.
- An encrypted file that Staff forward: they would still learn that there is something, and the person would need a password from somewhere.

## Consequences

- The file of Staff always carries the same sentence about what is not in it, whether or not there is anything.
- Staff answer an access request fully only by pointing the person to their own download, which needs them to be able to sign in.
- The own download covers every Organization at once and leaves no **Audit Record**.
- Both contain the same kinds of data otherwise. Reservations and Requests are in neither yet.

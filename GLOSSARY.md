# Tower

Tower is a multi-organization platform where the occupants of office and residential buildings reserve and request the services those buildings offer (meeting rooms, spa, lactation rooms, stationery, food, valet parking and more).

## Language

### Structure

**Organization**:
A real-estate company that operates **Buildings** on Tower. All data belongs to exactly one **Organization**.
_Avoid_: Tenant, company, client (when you mean the operator)

**Building**:
A physical office or residential property run by an **Organization**, with its own time zone, opening hours and closed days.
_Avoid_: Tower, club, torre, property

**Floor**:
A level of a **Building** where a **Resource** is located.
_Avoid_: Level, piso

### People and accounts

**Person**:
A human with a login who acts on Tower, whatever their role.
_Avoid_: User

**Client Account**:
The company or residential unit that consumes services in one or more **Buildings** and owns a **Wallet**.
_Avoid_: Customer, tenant, user parent, titular

**Account Owner**:
The **Member** who administers a **Client Account**, approves **Credit Requests** and invites other **Members**.
_Avoid_: Admin, parent user

**Member**:
A **Person** who belongs to a **Client Account** and may use services within the limits of their **Allocation**.
_Avoid_: Child user, employee, resident

**Staff**:
A **Person** who works for an **Organization** and operates services in the **Buildings** they are assigned to.
_Avoid_: Employee, operator

**Role**:
A named set of permissions granted to a **Person** within an **Organization** or a **Building**.
_Avoid_: Type, user type

**Invitation**:
A single-use offer that lets a **Person** join a **Client Account** or an **Organization**.
_Avoid_: Temporary password, sign-up link

**Access Request**:
A **Person**'s own petition to join a **Building**'s **Client Account**, which an administrator approves or rejects.
_Avoid_: Registration

### Services

**Service**:
Something a **Building** offers to occupants, either **Reservable**, **Requestable**, or both.
_Avoid_: Amenity, feature, product

**Reservable Service**:
A **Service** consumed during a time slot on a **Resource**.
_Avoid_: Booking service

**Requestable Service**:
A **Service** consumed by placing a **Request** that **Staff** fulfil.
_Avoid_: Order service

**Resource**:
A concrete bookable unit of a **Reservable Service** (a specific room, a treatment chair) with a capacity.
_Avoid_: Room, space, unit

**Reservation**:
A **Member**'s claim on a **Resource** for a time slot, which spends **Credits**.
_Avoid_: Booking, appointment

**Request**:
A **Member**'s ask for a **Requestable Service**, optionally with **Catalog Items**, that moves through states until fulfilled.
_Avoid_: Order, ticket

**Catalog Item**:
An orderable thing inside a **Requestable Service**, such as a dish or a stationery article, with a price in **Credits** and optional stock.
_Avoid_: Food, product, menu item

**Fulfillment Team**:
The group of **Staff** in a **Building** (kitchen, bar, valet, stationery) that works the queue of **Requests** for a **Service**.
_Avoid_: Chef, kitchen, department

**Cancellation Policy**:
The rule of a **Service** that decides how many **Credits** return when a **Reservation** is cancelled.
_Avoid_: Refund rule

**News Post**:
An announcement published by an **Organization** to the **Members** of its **Buildings**.
_Avoid_: Notice, article

### Credits

**Credit**:
Tower's internal unit of consumption, spent on **Reservations** and **Requests**; it is not a currency.
_Avoid_: Points, coins, balance

**Wallet**:
The **Credits** held by a **Client Account**, which are recharged on a schedule set by the **Organization**.
_Avoid_: Account balance, credit pocket

**Allocation**:
The portion of a **Wallet** a **Member** may spend in a period.
_Avoid_: Quota, limit

**Ledger Entry**:
An immutable record of **Credits** moving into, out of, or between **Wallets**; the **Wallet**'s balance is the sum of its entries.
_Avoid_: Transaction, history item

**Credit Request**:
A **Member**'s ask for more **Credits** that the **Account Owner** approves or declines.
_Avoid_: Top-up request

**Voucher**:
A grant issued by an administrator that covers **Credits** or a specific **Service** for a **Member**, with an expiry.
_Avoid_: Courtesy, coupon, gift

### Access

**Access Pass**:
A short-lived signed code, shown as a QR, that proves a **Reservation** and is validated by reception **Staff**.
_Avoid_: Ticket, token

**Door Integration**:
An external system (turnstile, door controller) authorised by a key limited to one **Building**.
_Avoid_: Security API

### Compliance

**Privacy Notice**:
A versioned statement of how personal data is handled, which a **Person** must accept.
_Avoid_: Terms, policy

**Consent**:
A **Person**'s recorded acceptance of a specific **Privacy Notice** version at a point in time.
_Avoid_: Agreement, opt-in

**Data Subject Request**:
A **Person**'s demand to access, correct, delete or object to the use of their personal data (ARCO in Mexico).
_Avoid_: GDPR request, privacy ticket

**Audit Record**:
An immutable entry naming who did a sensitive action, on what, and when.
_Avoid_: Log, trace

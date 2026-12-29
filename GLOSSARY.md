# Tower

Tower is a multi-organization platform where the occupants of office and residential buildings reserve and request the services those buildings offer (meeting rooms, spa, lactation rooms, stationery, food, valet parking and more), and where the homes of a building are owned and leased.

## Language

### Structure

**Organization**:
A real-estate company that operates **Buildings** on Tower and owns the **Units** it has not sold. All data belongs to exactly one **Organization**.
_Avoid_: Tenant, company, client (when you mean the operator)

**Building**:
A physical office or residential property run by an **Organization**, with its own time zone, opening hours and closed days.
_Avoid_: Tower, club, torre, property

**Floor**:
A level of a **Building** where a **Resource** is located.
_Avoid_: Level, piso

**Unit**:
A part of a **Building** that is owned and leased on its own: a home, an office, a shop, a parking space or a storage room.
_Avoid_: Dwelling, apartment, property, residential unit

### People and accounts

**Person**:
A human with a login who acts on Tower, whatever their role.
_Avoid_: User

**Client Account**:
The company or household that consumes services in one or more **Buildings** and answers for what they cost. It can also own or lease **Units**.
_Avoid_: Customer, tenant, user parent, titular

**Account Owner**:
The **Member** who administers a **Client Account**, answers for its **Leases** and invites other **Members**. Not to be confused with a **Unit Owner**.
_Avoid_: Admin, parent user, owner (alone)

**Member**:
A **Person** who belongs to a **Client Account** and may use the services it has access to.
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
A **Member**'s claim on a **Resource** for a time slot, which may have a **Price**.
_Avoid_: Booking, appointment

**Request**:
A **Member**'s ask for a **Requestable Service**, optionally with **Catalog Items**, that moves through states until fulfilled.
_Avoid_: Order, ticket

**Catalog Item**:
An orderable thing inside a **Requestable Service**, such as a dish or a stationery article, with a **Price** and optional stock.
_Avoid_: Food, product, menu item

**Fulfillment Team**:
The group of **Staff** in a **Building** (kitchen, bar, valet, stationery) that works the queue of **Requests** for a **Service**.
_Avoid_: Chef, kitchen, department

**Cancellation Policy**:
The rule of a **Service** that decides how much of the **Price** is given back when a **Reservation** is cancelled.
_Avoid_: Refund rule

**News Post**:
An announcement published by an **Organization** to the **Members** of its **Buildings**.
_Avoid_: Notice, article

### Ownership and leasing

**Unit Owner**:
Whoever owns a **Unit**: the **Client Account** that bought it or, while it is unsold, the **Organization**.
_Avoid_: Proprietor, owner (alone)

**Lease**:
The contract by which a **Unit Owner** lets a **Client Account** occupy a **Unit** from a day on, for a monthly rent. It stays in force, even past the agreed end, until someone ends it.
_Avoid_: Tenancy, rental, contract

**Landlord**:
The **Unit Owner** as a party to a **Lease**.
_Avoid_: Lessor, administrator

**Lessee**:
The **Client Account** that occupies a **Unit** under a **Lease** ("inquilino" in Spanish).
_Avoid_: Tenant, renter, resident

**Expense**:
What a **Unit**, or a whole **Building**, cost its **Unit Owner**: community fees, taxes, supplies, repairs. The **Unit Owner** bears it unless they pass it on to a **Lessee**.
_Avoid_: Bill, cost, charge

**Invoice**:
The document a supplier issued for an **Expense**, with its number, day and VAT. Tower keeps it and issues none.
_Avoid_: Receipt, bill

**Meter**:
The electricity or water of a **Unit** as one **Person** follows it, from the days they upload or the **Readings** they type. Only that Person sees it.
_Avoid_: Supply, device, consumption record

**Reading**:
What a **Meter** showed at the start of a day.
_Avoid_: Measurement, entry

**Tariff**:
The prices a **Person** copies from their supply contract, used to estimate the cost of next month.
_Avoid_: Plan, rate, **Price** (what a building **Service** costs)

### Money

**Price**:
What a time slot or a **Catalog Item** costs, in euros. Many **Services**, such as the common areas of a residential **Building**, have none: they are reserved but not paid.
_Avoid_: Credits, points, rate

**Charge**:
What a **Client Account** owes for one **Reservation** or **Request**: its **Price** less what the **Cancellation Policy** gave back.
_Avoid_: Transaction, consumption

**Voucher**:
A grant issued by an administrator that covers a specific **Service** for a **Member**, with an expiry.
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
A **Person**'s demand to access, correct, delete or restrict or object to the use of their personal data (ARCO in Mexico).
_Avoid_: GDPR request, privacy ticket

**Audit Record**:
An immutable entry naming who did a sensitive action, on what, and when.
_Avoid_: Log, trace

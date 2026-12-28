import { afterAll, beforeAll, expect, it } from "vitest";
import { createClient, type TestOrganization } from "../../test/helpers.ts";
import { startTestApp, type TestApp } from "../../test/support.ts";
import { createDb } from "../db/client.ts";
import { MAX_DOCUMENT_BYTES } from "./expense-document.ts";

let t: TestApp;
let handle: ReturnType<typeof createDb>;
let c: ReturnType<typeof createClient>;
let org: TestOrganization;
let admin: string;
let reader: string;
let olga: string;
let tino: string;
let buildingId: string;
let flat: string;
let sold: string;
let flatLease: string;
let soldLease: string;

interface Expense {
  id: string;
  as?: string;
  lease: { id: string } | null;
  document: { name: string; contentType: string; sizeBytes: number } | null;
}

const base = () => `/organizations/${org.id}`;
const id = (res: { json(): unknown }) => (res.json() as { id: string }).id;
const ids = (res: { json(): unknown }) => (res.json() as Expense[]).map((e) => e.id);
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const bill = {
  kind: "electricity",
  amountCents: 12_100,
  vatCents: 2_100,
  issuedOn: "2026-03-31",
  supplier: "Luz del Sur",
  invoiceNumber: "F-2026/17",
};
const add = (body: object, token: string) =>
  c.post(`${base()}/expenses`, { ...bill, buildingId, ...body }, token);
const pdf = (text = "hello") => new TextEncoder().encode(`%PDF-1.7\n${text}`);
const upload = (
  expenseId: string,
  content: Uint8Array<ArrayBuffer>,
  token: string,
  name = "luz.pdf",
) =>
  t.app.fetch(
    new Request(
      `http://localhost${base()}/expenses/${expenseId}/document?name=${encodeURIComponent(name)}`,
      {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/pdf" },
        body: content,
      },
    ),
  );
const download = (expenseId: string, token: string) =>
  t.app.fetch(
    new Request(`http://localhost${base()}/expenses/${expenseId}/document`, {
      headers: { authorization: `Bearer ${token}` },
    }),
  );

beforeAll(async () => {
  t = await startTestApp();
  handle = createDb(t.databaseUrl);
  c = createClient(t);
  org = await c.newOrganization("alpha");
  admin = (await c.onboard(org, "admin@example.com")).accessToken;
  const role = await handle.db.orm.public.Roles.create({
    organizationId: org.id,
    name: "Accountant",
    permissions: ["expenses.view"],
  });
  reader = (await c.onboard(org, "reader@example.com", role.id)).accessToken;
  const building = { name: "Residencial Sol", type: "residential", timeZone: "UTC" };
  buildingId = id(await c.post(`${base()}/buildings`, building, admin));
  const unit = async (name: string) =>
    id(await c.post(`${base()}/units`, { buildingId, name, kind: "home" }, admin));
  flat = await unit("1A");
  sold = await unit("2B");
  const join = async (email: string, name: string) => {
    await c.accept(email, name);
    return c.signIn(email);
  };
  const lease = async (unitId: string, name: string, token: string) =>
    id(
      await c.post(
        `${base()}/units/${unitId}/leases`,
        {
          kind: "primary_home",
          rentCents: 95_000,
          startsOn: day(-300),
          lessee: { name, email: `${name.toLowerCase()}@example.com` },
        },
        token,
      ),
    );
  flatLease = await lease(flat, "Tino", admin);
  tino = await join("tino@example.com", "Tino");
  await c.put(
    `${base()}/units/${sold}/owner`,
    { buyer: { name: "Olga", email: "olga@example.com" } },
    admin,
  );
  olga = await join("olga@example.com", "Olga");
  soldLease = await lease(sold, "Uma", olga);
}, 120_000);

afterAll(async () => {
  await handle?.close();
  await t?.stop();
});

it("records expenses of a building and of a unit, and corrects and deletes them", async () => {
  const whole = await add({ kind: "insurance", issuedOn: "2025-12-31" }, admin);
  expect(whole.statusCode).toBe(201);
  expect(whole.json()).toMatchObject({ unit: null, lease: null, paidOn: null, document: null });
  const one = await add({ unitId: flat }, admin);
  expect(one.json()).toMatchObject({ ...bill, unit: { id: flat, name: "1A" } });

  const list = (query: string) => c.get(`${base()}/expenses?${query}`, reader);
  expect(ids(await list(`buildingId=${buildingId}`))).toEqual([id(one), id(whole)]);
  expect(ids(await list("year=2025"))).toEqual([id(whole)]);
  expect(ids(await list(`unitId=${flat}&year=2026`))).toEqual([id(one)]);

  const { vatCents: _, ...rest } = bill;
  const paid = await c.put(
    `${base()}/expenses/${id(one)}`,
    { ...rest, paidOn: "2026-04-02" },
    admin,
  );
  expect(paid.json()).toMatchObject({ paidOn: "2026-04-02", vatCents: null });
  expect((await c.del(`${base()}/expenses/${id(whole)}`, reader)).statusCode).toBe(403);
  expect((await c.del(`${base()}/expenses/${id(whole)}`, admin)).statusCode).toBe(204);
  expect((await c.get(`${base()}/expenses/${id(whole)}`, admin)).statusCode).toBe(404);
});

it("rejects what cannot be right", async () => {
  expect((await add({ amountCents: 0, vatCents: 0 }, admin)).statusCode).toBe(400);
  expect((await add({ vatCents: 12_101 }, admin)).statusCode).toBe(400);
  expect((await add({ issuedOn: "2026-02-30" }, admin)).statusCode).toBe(400);
  // A lease of another unit, and a lease on an expense of the whole building.
  expect((await add({ unitId: flat, leaseId: soldLease }, admin)).statusCode).toBe(400);
  expect((await add({ leaseId: flatLease }, admin)).statusCode).toBe(400);
  expect((await add({ unitId: flat }, reader)).statusCode).toBe(403);
  expect((await add({}, olga)).statusCode).toBe(403);
});

it("shows the lessee only what they bear", async () => {
  const theirs = id(await add({ unitId: flat, leaseId: flatLease }, admin));
  const ours = id(await add({ unitId: flat, kind: "property_tax" }, admin));
  const mine = (await c.get("/me/expenses", tino)).json() as Expense[];
  expect(mine).toHaveLength(1);
  expect(mine[0]).toMatchObject({ id: theirs, as: "lessee" });
  expect((await c.get(`${base()}/expenses/${theirs}`, tino)).statusCode).toBe(200);
  expect((await c.get(`${base()}/expenses/${ours}`, tino)).statusCode).toBe(404);
  expect((await c.put(`${base()}/expenses/${theirs}`, bill, tino)).statusCode).toBe(403);
  expect((await c.del(`${base()}/expenses/${theirs}`, tino)).statusCode).toBe(403);
});

it("keeps the expenses of a sold unit between its owner and their lessee", async () => {
  expect((await add({ unitId: sold }, admin)).statusCode).toBe(403);
  const hers = id(await add({ unitId: sold, leaseId: soldLease }, olga));
  await upload(hers, pdf(), olga);
  expect((await c.get("/me/expenses", olga)).json()).toMatchObject([{ id: hers, as: "owner" }]);

  expect((await c.get(`${base()}/expenses/${hers}`, admin)).statusCode).toBe(404);
  expect((await download(hers, admin)).status).toBe(404);
  expect(ids(await c.get(`${base()}/expenses?unitId=${sold}`, admin))).toEqual([]);
  const csv = await c.get(`${base()}/portfolio/expenses.csv?from=2026-01-01&to=2026-12-31`, reader);
  expect(csv.body).toContain("Residencial Sol,1A,electricity,Luz del Sur,F-2026/17");
  expect(csv.body).not.toContain("2B");
  const audit = (await handle.db.orm.public.AuditRecords.all()).filter((r) => r.subjectId === hers);
  expect(audit.map((r) => r.action).sort()).toEqual([
    "expense.created",
    "expense.document_attached",
  ]);
  expect(audit.map((r) => r.metadata)).toEqual([{}, {}]);
});

it("leaves an expense with whoever recorded it when the unit is sold", async () => {
  const third = id(
    await c.post(`${base()}/units`, { buildingId, name: "3C", kind: "home" }, admin),
  );
  const before = id(await add({ unitId: third }, admin));
  const account = (
    (await c.get("/me/units", olga)).json() as { ownerAccount: { id: string } }[]
  )[0]!.ownerAccount.id;
  await c.put(`${base()}/units/${third}/owner`, { ownerAccountId: account }, admin);
  expect((await c.get(`${base()}/expenses/${before}`, admin)).statusCode).toBe(200);
  expect((await c.get(`${base()}/expenses/${before}`, olga)).statusCode).toBe(404);
  expect((await c.put(`${base()}/expenses/${before}`, bill, admin)).statusCode).toBe(200);
});

it("keeps the file of the invoice, for those who see the expense", async () => {
  const expense = id(await add({ unitId: flat, leaseId: flatLease }, admin));
  expect((await download(expense, admin)).status).toBe(404);
  expect((await upload(expense, pdf(), reader)).status).toBe(403);
  expect((await upload(expense, pdf(), tino)).status).toBe(403);
  const html = new TextEncoder().encode("<script>alert(1)</script>");
  expect((await upload(expense, html, admin)).status).toBe(400);
  const big = new Uint8Array(MAX_DOCUMENT_BYTES + 1);
  big.set(pdf());
  expect((await upload(expense, big, admin)).status).toBe(413);

  await upload(expense, pdf("first"), admin);
  const attached = await upload(expense, pdf("second"), admin, 'Luz "marzo" ñ.pdf');
  expect(((await attached.json()) as Expense).document).toEqual({
    name: 'Luz "marzo" ñ.pdf',
    contentType: "application/pdf",
    sizeBytes: pdf("second").byteLength,
  });
  for (const token of [admin, reader, tino]) {
    const file = await download(expense, token);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("application/pdf");
    expect(file.headers.get("content-disposition")).toBe(
      "attachment; filename*=UTF-8''Luz%20%22marzo%22%20%C3%B1.pdf",
    );
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(pdf("second"));
  }
  expect((await download(expense, olga)).status).toBe(404);
  expect((await c.del(`${base()}/expenses/${expense}`, admin)).statusCode).toBe(204);
  expect(await handle.db.orm.public.ExpenseDocuments.where({ expenseId: expense }).all()).toEqual(
    [],
  );
});

it("changes and deletes several at once, all or none, and only the organization's", async () => {
  const some = [
    id(await add({ supplier: "Before" }, admin)),
    id(await add({ unitId: flat, supplier: "Before" }, admin)),
  ];
  const hers = id(await add({ unitId: sold }, olga));
  const change = (expenseIds: string[], changes: object, token = admin) =>
    c.patch(`${base()}/expenses`, { expenseIds, changes }, token);
  const read = async (expenseId: string, token = admin) =>
    (await c.get(`${base()}/expenses/${expenseId}`, token)).json();

  // Twice the same one is once, and what is not named stays.
  const paid = await change([...some, some[0]!], { paidOn: "2026-04-02" });
  expect(paid.statusCode).toBe(204);
  for (const one of some)
    expect(await read(one)).toMatchObject({
      paidOn: "2026-04-02",
      supplier: "Before",
      vatCents: 2_100,
    });
  await change([some[0]!], { paidOn: null, supplier: " ", amountCents: 5_000 });
  expect(await read(some[0]!)).toMatchObject({ paidOn: null, supplier: null, amountCents: 5_000 });

  // Less than the VAT it includes.
  expect((await change(some, { amountCents: 2_000 })).statusCode).toBe(400);
  expect(await read(some[1]!)).toMatchObject({ amountCents: 12_100 });
  for (const changes of [{}, { leaseId: flatLease }, { amountCents: null }])
    expect((await change(some, changes)).statusCode).toBe(400);
  expect((await change([], { paidOn: null })).statusCode).toBe(400);

  const remove = (expenseIds: string[], token = admin) =>
    c.post(`${base()}/expenses/deletions`, { expenseIds }, token);
  expect((await change([...some, hers], { supplier: "After" })).statusCode).toBe(403);
  expect((await remove([...some, hers])).statusCode).toBe(403);
  for (const token of [reader, olga, tino]) {
    expect((await change(some, { supplier: "After" }, token)).statusCode).toBe(403);
    expect((await remove(some, token)).statusCode).toBe(403);
  }
  expect(await read(some[1]!)).toMatchObject({ supplier: "Before" });
  expect(await read(hers, olga)).toMatchObject({ supplier: "Luz del Sur" });
  expect((await remove(some)).statusCode).toBe(204);
  for (const one of some)
    expect((await c.get(`${base()}/expenses/${one}`, admin)).statusCode).toBe(404);
  await c.del(`${base()}/expenses/${hers}`, olga);
});

it("gives private leases and expenses only to the person, not to staff who export", async () => {
  await add({ unitId: sold, leaseId: soldLease }, olga);
  await add({ unitId: flat, leaseId: flatLease }, admin);
  const exported = async (token: string) => {
    const filed = await c.post(`${base()}/data-subject-requests`, { type: "export" }, token);
    const file = await c.get(`${base()}/data-subject-requests/${id(filed)}/export`, admin);
    return file.json() as { leases: object[]; expenses: object[]; notIncluded: string };
  };
  const hers = await exported(olga);
  expect(hers).toMatchObject({ leases: [], expenses: [] });
  // What the Organization itself is a party to stays in the file.
  const his = await exported(tino);
  expect(his.leases).toMatchObject([{ unit: "1A", as: "lessee", rentCents: 95_000 }]);
  expect(his.expenses).not.toHaveLength(0);
  // The same words with and without something private.
  expect(his.notIncluded).toBe(hers.notIncluded);

  const own = await c.get("/me/data", olga);
  expect(own.headers["content-disposition"]).toContain("attachment");
  const { organizations } = own.json() as { organizations: { expenses: object[] }[] };
  expect(own.body).toContain("lease.created");
  expect(organizations).toMatchObject([
    { leases: [{ unit: "2B", as: "landlord", rentCents: 95_000 }] },
  ]);
  expect(organizations[0]!.expenses).toContainEqual(
    expect.objectContaining({ unit: "2B", as: "owner", amountCents: 12_100 }),
  );
  expect((await c.get("/me/data")).statusCode).toBe(401);
});

it("does not let staff become the lessee of a private owner before they join", async () => {
  const accounts = (await c.get(`${base()}/client-accounts`, admin)).json() as {
    id: string;
    name: string;
  }[];
  const uma = `${base()}/client-accounts/${accounts.find(({ name }) => name === "Uma")!.id}`;
  await c.post(`${uma}/invitations`, { email: "reader@example.com" }, admin);
  const { personId } = (await c.accept("reader@example.com")).json() as { personId: string };
  expect((await c.put(`${uma}/owner`, { personId }, admin)).statusCode).toBe(403);
  const invitation = { email: "uma@example.com" };
  const lease = `${base()}/leases/${soldLease}/invitations`;
  expect((await c.post(lease, invitation, admin)).statusCode).toBe(403);
  expect((await c.post(lease, invitation, olga)).statusCode).toBe(201);
  expect((await c.accept("uma@example.com", "Uma")).statusCode).toBe(201);
  const mine = await c.get("/me/leases", await c.signIn("uma@example.com"));
  expect(mine.json()).toMatchObject([{ id: soldLease, as: "lessee" }]);
});

it("does not show staff in the audit trail what a private owner does", async () => {
  const { id: olgaId } = (await c.get("/me", olga)).json() as { id: string };
  // Ending a lease in the past also closes the access of its lessee, which the system records.
  await c.post(`${base()}/leases/${soldLease}/end`, { endedOn: day(-10) }, olga);
  const records = await handle.db.orm.public.AuditRecords.where({ organizationId: org.id }).all();
  const kept = records.filter((r) => r.isPrivate);
  expect(new Set(kept.map((r) => r.action))).toEqual(
    new Set([
      "lease.created",
      "lease.ended",
      "lease.access_closed",
      "invitation.created",
      "expense.created",
      "expense.deleted",
      "expense.document_attached",
    ]),
  );

  const listed = (await c.get(`${base()}/audit-records?limit=200`, admin)).json() as {
    id: string;
    action: string;
    actorPersonId: string;
  }[];
  const csv = await c.get(
    `${base()}/reports/audit.csv?from=${day(-1)}T00:00:00Z&to=${day(1)}T00:00:00Z`,
    admin,
  );
  expect(csv.statusCode).toBe(200);
  for (const record of kept) {
    expect(listed.map((r) => r.id)).not.toContain(record.id);
    expect(csv.body).not.toContain(record.id);
  }
  const hers = listed.filter((r) => r.actorPersonId === olgaId).map((r) => r.action);
  expect(new Set(hers)).toEqual(new Set(["invitation.accepted", "data_subject_request.filed"]));
  // What the Organization does with its own is still there, and does not say that others are not.
  expect(listed.map((r) => r.action)).toEqual(
    expect.arrayContaining(["lease.created", "expense.created", "expense.deleted"]),
  );
  expect(listed[0]).not.toHaveProperty("isPrivate");
});

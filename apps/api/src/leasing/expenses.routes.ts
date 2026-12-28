import { z } from "zod";
import { EXPENSE_KINDS } from "../db/enums.ts";
import { actor, type Route, route, strict } from "../http/router.ts";
import { cents, day, organizationParams, organizationParamsWith, uuid } from "../http/schemas.ts";
import { DOCUMENT_TYPES, documentResponse, readDocument } from "./expense-document.ts";
import type { ExpensesService } from "./expenses.service.ts";

const text = (max: number) => z.string().trim().max(max).nullable().optional();

const expense = {
  kind: z.enum(EXPENSE_KINDS),
  description: text(500),
  amountCents: cents.min(1).meta({ description: "The whole amount in euro cents, VAT included" }),
  vatCents: cents.nullable().optional().meta({ description: "How much of the amount is VAT" }),
  issuedOn: day.meta({ description: "The day of the invoice or receipt" }),
  paidOn: day.nullable().optional().meta({ description: "Without it, the expense is pending" }),
  supplier: text(120),
  invoiceNumber: text(60),
  leaseId: uuid
    .nullable()
    .optional()
    .meta({ description: "The lease whose lessee bears it, and can see it. Null is the owner" }),
};

const expenseIds = z
  .array(uuid)
  .min(1)
  .max(1000)
  .meta({ description: "Expenses of the organization itself; all of them change, or none" });

const { kind, issuedOn, paidOn, amountCents, supplier, invoiceNumber } = expense;
const changes = strict({
  kind: kind.optional(),
  issuedOn: issuedOn.optional(),
  paidOn,
  amountCents: amountCents.optional(),
  supplier,
  invoiceNumber,
}).refine((changes) => Object.keys(changes).length > 0, { message: "must change something" });

const EXPENSES = "/organizations/:organizationId/expenses";
const expenseParams = organizationParamsWith("expenseId");

export function expensesRoutes(expenses: ExpensesService): Route[] {
  return [
    // Staff record the Expenses of the Organization and each owner their own, so those without a
    // `permission` check it in the service.
    route({
      method: "POST",
      path: EXPENSES,
      params: organizationParams,
      body: strict({
        ...expense,
        buildingId: uuid,
        unitId: uuid
          .nullable()
          .optional()
          .meta({ description: "Null is an expense of the whole building" }),
      }),
      handler: ({ params, body, session }) => expenses.create(actor(params, session), body),
    }),
    route({
      method: "GET",
      path: EXPENSES,
      permission: "expenses.view",
      params: organizationParams,
      query: strict({
        buildingId: uuid.optional(),
        unitId: uuid.optional(),
        year: z.coerce.number().int().min(1900).max(2200).optional(),
      }),
      handler: ({ params, query }) => expenses.list(params.organizationId, query),
    }),
    route({
      method: "PATCH",
      path: EXPENSES,
      permission: "expenses.manage",
      status: 204,
      params: organizationParams,
      body: strict({ expenseIds, changes }),
      handler: ({ params, body, session }) =>
        expenses.change(actor(params, session), body.expenseIds, body.changes),
    }),
    route({
      method: "POST",
      path: `${EXPENSES}/deletions`,
      permission: "expenses.manage",
      status: 204,
      params: organizationParams,
      body: strict({ expenseIds }),
      handler: ({ params, body, session }) =>
        expenses.removeAll(actor(params, session), body.expenseIds),
    }),
    route({
      method: "GET",
      path: `${EXPENSES}/:expenseId`,
      params: expenseParams,
      handler: ({ params, session }) => expenses.get(actor(params, session), params.expenseId),
    }),
    route({
      method: "PUT",
      path: `${EXPENSES}/:expenseId`,
      params: expenseParams,
      body: strict(expense),
      handler: ({ params, body, session }) =>
        expenses.update(actor(params, session), params.expenseId, body),
    }),
    route({
      method: "DELETE",
      path: `${EXPENSES}/:expenseId`,
      status: 204,
      params: expenseParams,
      handler: ({ params, session }) => expenses.remove(actor(params, session), params.expenseId),
    }),
    route({
      method: "PUT",
      path: `${EXPENSES}/:expenseId/document`,
      params: expenseParams,
      query: strict({ name: z.string().trim().min(1).max(200) }),
      upload: DOCUMENT_TYPES,
      handler: async ({ params, query, session, request }) => {
        const scope = actor(params, session);
        // Before reading megabytes from someone who may not write here.
        await expenses.assertCanChange(scope, params.expenseId);
        const file = await readDocument(request);
        return expenses.attach(scope, params.expenseId, { name: query.name, ...file });
      },
    }),
    route({
      method: "GET",
      path: `${EXPENSES}/:expenseId/document`,
      params: expenseParams,
      handler: async ({ params, session }) =>
        documentResponse(await expenses.document(actor(params, session), params.expenseId)),
    }),
    route({
      method: "GET",
      path: "/me/expenses",
      handler: ({ session }) => expenses.mine(session.user.id),
    }),
  ];
}

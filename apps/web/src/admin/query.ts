/** What the address of a table says: its filters, order, page and what is open beside it. */
export type Query = Record<string, string>;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Only the names the page knows, and only with a value. */
export async function readQuery(searchParams: SearchParams, names: readonly string[]) {
  const given = await searchParams;
  const query: Query = {};
  for (const name of names) {
    const value = given[name];
    if (typeof value === "string" && value.trim()) query[name] = value.trim();
  }
  return query;
}

/** The address with some values changed; `undefined` takes one away. */
export function withQuery(path: string, query: Query, changes: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries({ ...query, ...changes }))
    if (value) search.set(name, value);
  return search.size > 0 ? `${path}?${search}` : path;
}

export const omit = (query: Query, ...names: string[]): Query =>
  Object.fromEntries(Object.entries(query).filter(([name]) => !names.includes(name)));

# The web is built with Tailwind and shadcn/ui

The web is styled with hand-written CSS modules, and every panel, menu and table control is our own code, including how it behaves with a keyboard. We will use **Tailwind CSS 4** for the styles and **shadcn/ui on Base UI** for the components: accessible behaviour that we do not write, in code that stays in the repository and that we can change.

## Decision

- **Components live in the web app** (ADR 0030), the generic ones apart from those about Expenses, Leases and the like.
- **shadcn first.** A component comes from shadcn and is then customized. We write our own only for what shadcn does not have.
- **Styles are Tailwind classes**, in the component. A class of our own only organises them, never replaces them.
- **`packages/design-tokens` stays the only source** (ADR 0011). It also emits the variables under the names shadcn expects (`--background`, `--primary`) and their mapping to Tailwind. Components use those names, never a colour of Tailwind's palette.
- **A theme is a set of variables, read when the page runs.** An installation on its own server can change colours and corners without building the images again.
- **One light theme.** The dark theme is not part of this change.
- **First one app, then screen by screen.** The apps are joined without changing how anything looks. Then CSS modules and Tailwind live together until the last screen moves, and each module is deleted with its screen.
- **Only the web changes.** The sign-in pages, the emails and the native apps keep their own styles and take the same tokens.

## Considered Options

- Keep CSS modules: no new dependencies, but we keep writing and testing dialogs, menus and comboboxes ourselves.
- shadcn/ui on Radix: still supported, but Base UI is the default for new projects since July 2026.
- A component library installed as a dependency, such as Mantine or MUI: less code of ours, but its own design and theming, which is harder to change.
- A `packages/ui` for the components: the monorepo layout of shadcn, useful with two web apps, not with one.
- All screens at once: never two ways of styling, but one change too large to review.

## Consequences

- The base styles of Tailwind apply to screens that have not moved, and styles outside a layer win over utilities. `base.css` must move into a layer in the first change, and every screen must be looked at then.
- The components are copies. Fixes from shadcn do not arrive by updating a dependency.
- `bun fmt` sorts the classes (`sortTailwindcss` in `bunfig.toml`), which was not verified when ADR 0001 chose the formatter.
- Tables stay on TanStack (ADR 0024).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Components and styles (ADR 0029)

- **Use shadcn/ui first, then customize it.** Before writing any piece of interface, look for it in shadcn (the `shadcn` skill, or `bunx --bun shadcn@latest search`) and add it with `bunx --bun shadcn@latest add <component>`.
- Customize the added file in `src/components/ui` as little as the design needs, and keep its variants and structure. Do not replace it with code of our own.
- Write a component from scratch only when shadcn has none, and say so.
- **Style with Tailwind, always.** A change to how a component looks goes in its classes, in `src/components/ui`.
- **No CSS classes of our own**, and no new CSS modules, except to organise Tailwind: to name a group of its classes that repeats (`@apply`, `@utility` or `cva`).
- A screen that is touched moves from its CSS module to Tailwind.
- Colours and corners come from the variables of `packages/design-tokens`.
- A link that looks like a button takes `cn(buttonVariants(…))`: without `cn`, the classes of the variants and of the size contradict each other.

# Contributing to Tower

Tower is source-available under the [PolyForm Noncommercial 1.0.0](./docs/adr/0002-polyform-noncommercial-license.md) license. It is not for commercial use.

## How to take part

- **Issues are open to everyone.** Use them for bugs, questions and ideas. Search first to avoid duplicates, and describe what you expected and what happened.
- **Pull requests are limited to collaborators.** GitHub rejects pull requests from anyone else. If you want to propose a change, open an issue first and describe it; a collaborator can invite you or take it forward.
- **Security problems** are not issues. Follow [SECURITY.md](./SECURITY.md).
- **Documentation** on how to use and how Tower is built lives in the project wiki.

## Language

Code, identifiers, API routes, commits, issues and documentation are in English. The apps themselves are localised (es and en).

## Vocabulary and decisions

Use the terms in [GLOSSARY.md](./GLOSSARY.md). If a term is missing or fuzzy, fix the glossary in the same pull request. Architecture decisions are recorded in [docs/adr](./docs/adr), and the roadmap is in [docs/PLAN.md](./docs/PLAN.md). A change that reverses an ADR needs a new ADR that explains why.

## Setup

Tools are pinned in `mise.toml`; nothing is installed globally.

```sh
mise install
mise run setup
```

## Branches and pull requests

- Work on a branch and open a pull request into `main`. Do not push directly to `main`.
- Pull requests are merged with **squash only**. The pull request title becomes the commit on `main`, so it must be a Conventional Commit.

### Conventional Commits

```
type(scope): summary
```

- **Types:** `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `build`, `ci`, `chore`, `revert`.
- **Scope:** the app or package the change touches: `api`, `web`, `admin`, `ios`, `android`, or a package name. Omit it only for changes that span the repository.
- **Summary:** imperative, lower case, under 72 characters, with no trailing period.
- **Breaking changes:** add `!` after the scope (`feat(api)!: ...`) and explain it in the body.

Examples: `feat(api): add reservation overlap constraint`, `fix(ios): keep the access pass visible when offline`, `docs: clarify credit refund policy`.

Each app is versioned on its own from these commits by Release Please (`release-please-config.json`), so a wrong type or scope produces a wrong release. Register each new app in that config and in `.release-please-manifest.json`.

## Before opening a pull request

- Keep it focused on one change.
- Add or update tests for behaviour you change.
- Run the lint, format and test tasks for the apps you touched.
- Update the glossary, ADRs and wiki when the change affects them.
- Never commit secrets, credentials or personal data.

## License of contributions

By contributing, you agree that your contribution is licensed under the same terms as the project.

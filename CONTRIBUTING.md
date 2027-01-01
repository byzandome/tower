# Contributing to Tower

Tower is source-available under the [PolyForm Noncommercial 1.0.0](./docs/adr/0002-polyform-noncommercial-license.md) license. It is not for commercial use.

## How to take part

- **Issues are open to everyone.** Use them for bugs, questions and ideas. Search first to avoid duplicates, and describe what you expected and what happened.
- **Pull requests are limited to collaborators.** GitHub rejects pull requests from anyone else. If you want to propose a change, open an issue first and describe it; a collaborator can invite you or take it forward.
- **Security problems** are not issues. Follow [SECURITY.md](./SECURITY.md).
- **Documentation** lives in this repository: how to run it in [README.md](./README.md) and [docs/DEPLOY.md](./docs/DEPLOY.md), and why it is built this way in [docs/adr](./docs/adr).

## Language

Code, identifiers, API routes, commits, issues and documentation are in English. The apps themselves are localised (es and en).

## Vocabulary and decisions

Use the terms in [GLOSSARY.md](./GLOSSARY.md). If a term is missing or fuzzy, fix the glossary in the same pull request. Architecture decisions are recorded in [docs/adr](./docs/adr), and the roadmap is in [docs/PLAN.md](./docs/PLAN.md). A change that reverses an ADR needs a new ADR that explains why.

## Setup

To run Tower, follow [Getting started](./README.md#getting-started). Tests also need Docker.

If you work with the coding-agent skills in `.agents/skills`, also install what they use (`mise.agents.toml`: Java, Clojure, Python, `gh`, `agent-browser` with its Chrome build, the quality-gate tools and a `gh` extension, for which `gh auth login` is needed first):

```sh
mise -E agents install
mise -E agents run setup
```

To have these tools on your `PATH` always, create `.miserc.toml` (ignored by git) with `env = ["agents"]`.

## Branches and pull requests

- Work on a branch and open a pull request into `main`. Do not push directly to `main`.
- Pull requests are merged with **squash only**. The pull request title becomes the commit on `main`, so it must be a Conventional Commit.

### Conventional Commits

```
type(scope): summary
```

- **Types:** `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `build`, `ci`, `chore`, `revert`.
- **Scope:** the app or package the change touches: `api`, `shell`, `web`, `admin`, `ios`, `android`, `infra`, or a package name. Omit it only for changes that span the repository.
- **Summary:** imperative, lower case, under 72 characters, with no trailing period.
- **Breaking changes:** add `!` after the scope (`feat(api)!: ...`) and explain it in the body.

Examples: `feat(api): add reservation overlap constraint`, `fix(ios): keep the access pass visible when offline`, `docs: clarify cancellation policy`.

Release Please calculates the version of Tower and writes its changelog from these commits, so a wrong type produces a wrong release.

## Before opening a pull request

- Keep it focused on one change.
- Add or update tests for behaviour you change.
- Run the lint, format and test tasks for the apps you touched.
- Update the glossary, the ADRs and the other documents when the change affects them.
- Never commit secrets, credentials or personal data.

## License of contributions

By contributing, you agree that your contribution is licensed under the same terms as the project.

## Releases

Everything on the server has one version ([ADR 0028](./docs/adr/0028-one-version-for-the-server.md)). Release Please keeps one release pull request up to date with `main`; merging it creates the tag `vX.Y.Z` and the GitHub release. That needs a GitHub App, because the checks of pull requests opened with the default `GITHUB_TOKEN` wait for approval.

One-time setup for maintainers:

1. In the account that owns the repository, create a GitHub App (Settings, Developer settings) with repository permissions **Contents: read and write** and **Pull requests: read and write**, and install it on this repository.
2. Add the repository variable `RELEASE_APP_ID` (the App ID) and the secret `RELEASE_APP_PRIVATE_KEY` (a generated private key, the whole PEM).

Until both exist the workflow falls back to `GITHUB_TOKEN` and a maintainer must approve the checks of each release pull request.

# One version for everything that runs on the server

The API, the shell, web and admin each had their own version, tag, changelog and release pull request. But they share contracts, strings and components and are deployed together, so nobody could tell which versions work with each other, and one change to several apps was announced several times. They now share **one version of Tower**, with one tag (`v0.9.0`), one changelog and one release pull request.

## Decision

- The version is the one in the root `package.json`. The apps have none of their own.
- Release Please keeps a single release pull request up to date with `main`. **Merging it publishes the release**, and a maintainer decides when: it is not merged automatically.
- Before 1.0, a feature or a breaking change raises the minor version and a fix raises the patch.
- `apps/ios` and `apps/android` will have versions of their own when they exist, because the stores publish them at their own pace. They will be separate packages of `release-please-config.json`, excluded from the root one.

## Considered Options

- A version per app: useful when each is released alone, which has not happened.
- A version per app raised together (the `linked-versions` plugin): the numbers match, but there are still four tags and four changelogs for one release.

## Consequences

- Changes to `infra` and `packages` now count. Before, a fix that touched only the Keycloak realm was in no release.
- An app can get a new version without having changed.
- The series continues from 0.8.0, the last version of the API. The earlier tags (`api-v0.8.0`, `web-v0.3.0` and so on) do not belong to it.

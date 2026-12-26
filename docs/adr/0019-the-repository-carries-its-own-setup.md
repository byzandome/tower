# The repository carries its own setup

Anyone who clones Tower must be able to run it. The Keycloak realm was defined in a private repository, next to the realms of other apps, so nobody else could sign in.

## Decision

- **Tower defines its own realm** in `infra/keycloak` (Terraform). There is one definition: `docker-compose.yml` applies it to a local Keycloak, and a server applies it with its own variables.
- **Nothing here names a particular server.** Its values (`server.tfvars`), the Terraform state and the secrets stay out of git; `docs/DEPLOY.md` explains what is needed.
- **Running Keycloak itself is not part of Tower.** A server may share one Keycloak between apps, with one realm each.

## Considered Options

- A realm export in JSON, imported by Keycloak at start: simpler locally, but it is only read when the realm does not exist, so a server would need a second definition.
- A Terraform module shared between apps: Tower would depend again on something outside this repository.

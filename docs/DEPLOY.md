# Running Tower on a server

This guide does not depend on a hosting provider: you need somewhere to run four containers, PostgreSQL 18, a mail server and a Keycloak 26.8 or later with HTTPS. For your own machine, follow [Getting started](../README.md#getting-started) instead.

## 1. Keycloak

`infra/keycloak` defines the realm: sign-up, email verification, the client `tower-shell`, which signs people in on the web, `tower-user-admin`, which the API uses to delete the account of an erased Person, and the public client `tower-web`, for `mise run dev:login`. It is the same definition local development uses.

You need a client in the `master` realm with the role `admin` and the default scope `kc-admin-api`.

```sh
cd infra/keycloak
cp server.tfvars.example server.tfvars    # then change the values
export KEYCLOAK_URL=https://auth.example.com
export KEYCLOAK_CLIENT_ID=... KEYCLOAK_CLIENT_SECRET=...
export TF_VAR_smtp_password=...           # only if the mail server has a login
terraform init
terraform apply -var-file=server.tfvars
```

The sign-in pages and account emails have Tower's look when the theme `infra/keycloak/themes/tower` is installed. Copy that folder to `themes/` in your Keycloak (`/opt/keycloak/themes/tower` in the official image, as a volume or in your own image), restart it, set `login_theme = "tower"` and `email_theme = "tower"` in `server.tfvars` and apply again. Without it, leave both unset: Keycloak uses its default look. Keycloak caches themes, so restart it after updating the folder.

- Read the plan before accepting it. **Destroying the realm deletes every account.**
- `terraform.tfstate` holds secrets and is ignored by git. Keep it, and keep it private: without it Terraform tries to create the realm again.
- Later runs need `TF_VAR_smtp_password` too, or the password is removed from the realm.

## 2. Variables of the API

| Variable | Needed | Value |
|---|---|---|
| `DATABASE_URL` | yes | `postgres://user:password@host:5432/database` |
| `ACCESS_PASS_SECRET` | yes | Random, 32 characters or more. Signs the Access Passes |
| `OIDC_ISSUER` | yes | `https://auth.example.com/realms/tower`, exactly as the tokens name it |
| `SMTP_URL` or `RESEND_API_KEY` | yes | How Tower sends mail. Resend wins if both are set |
| `KEYCLOAK_ADMIN_CLIENT_ID` | to erase Persons | `tower-user-admin` |
| `KEYCLOAK_ADMIN_CLIENT_SECRET` | to erase Persons | `terraform output -raw user_admin_client_secret` |
| `APP_URL` | recommended | Where the links in emails point: the address of the shell |
| `MAIL_FROM` | recommended | `Tower <no-reply@example.com>` |
| `TRUST_PROXY` | behind a proxy | `true` only if the proxy sets `X-Forwarded-For` |
| `CLIENT_ADDRESS_SECRET` | proxy between shell and API | Random, 32 characters or more, the same in both |
| `SENTRY_DSN` | no | Sends unexpected errors to Sentry or anything that speaks its protocol. Temps sets it |
| `SENTRY_INGEST_HOST` | no | Replaces the host of `SENTRY_DSN`, if the container cannot send events to it |
| `OIDC_JWKS_URI` | no | If the container cannot reach the issuer's address |
| `OIDC_AUDIENCE`, `PORT`, `JOBS_ENABLED` | no | `tower-api`, `3000`, `true` |

The container must reach Keycloak: to read the realm's public keys and, to erase a Person, `/admin/realms/tower`.

## 3. Variables of the web

People only open the shell (ADR 0020), at `APP_URL`. It must reach Keycloak, PostgreSQL, the API and the two zones; web and admin only need to reach the shell.

| App | Variable | Value |
|---|---|---|
| shell | `APP_URL` | `https://tower.example.com`, the same as `app_url` of the realm |
| shell | `API_URL`, `WEB_URL`, `ADMIN_URL` | Addresses of the other three, as the shell reaches them |
| shell | `DATABASE_URL` | May be the database of the API: the shell only uses its own schema, `shell`, and creates it |
| shell | `OIDC_ISSUER` | The same as in the API |
| shell | `SHELL_CLIENT_SECRET` | `terraform output -raw shell_client_secret` |
| shell | `CLIENT_ADDRESS_SECRET` | The same as in the API, if set there |
| shell | `TRUST_PROXY` | `true` only if the proxy in front sets `X-Forwarded-For` |
| web, admin | `SHELL_URL` | Address of the shell, as they reach it |

The API limits some requests per address. For it to see the visitor and not the shell, `TRUST_PROXY` must be `true` in both, and either nothing between them replaces `X-Forwarded-For` or both have `CLIENT_ADDRESS_SECRET`.

### Error tracking

The shell, web and admin take `SENTRY_DSN` and `SENTRY_INGEST_HOST` as the API does, each with the DSN of its own project; without a DSN they send nothing. Web and admin also read:

| Variable | Needed | Value |
|---|---|---|
| `SENTRY_TUNNEL` | no | Path of the same domain that forwards browser events. Temps sets it; without it the browser posts to the host of `SENTRY_DSN` |
| `SENTRY_RELEASE` | no | Names the release, to match source maps. Temps sets it to the commit |

The images of web and admin keep their source maps in `/app/dist`, where Temps reads them; they are not served. For another error tracker, upload that folder for the same release: a file is named `app:///dist/...` in the events.

Events carry the error, its stack and the browser, never the Person, cookies, headers or query strings (ADR 0012).

## 4. Images, migrations and start

```sh
for app in api shell web admin; do docker build -f apps/$app/Dockerfile -t tower-$app .; done
docker run --rm --env-file server.env tower-api ./tower-migrate
docker run -d --env-file server.env -p 3000:3000 tower-api
```

Run `./tower-migrate` before starting **every** release; the server never migrates by itself. The other three run the same way, each with its own variables, and also listen on port 3000.

Web and admin limit the heap of Node.js to 96 MB (`NODE_OPTIONS` in their Dockerfile). Raise it if one ends with "heap out of memory".

Health checks: `/health` in the API and web, `/admin/health` in admin and `/auth/health` in the shell.

## 5. First Organization

```sh
docker run --rm --env-file server.env tower-api ./tower-create-organization \
  --name "Mirador Realty" --slug mirador --admin-email ana@example.com --locale es
```

It sends an Invitation. Its link opens the web, where the person signs in or registers, and accepts it.

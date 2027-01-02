# Running Tower on a server

This guide does not depend on a hosting provider: you need somewhere to run two containers, PostgreSQL 18, a mail server and a Keycloak 26.8 or later with HTTPS. For your own machine, follow [Getting started](../README.md#getting-started) instead.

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
| `APP_URL` | recommended | Where the links in emails point: the address of the web |
| `MAIL_FROM` | recommended | `Tower <no-reply@example.com>` |
| `TRUST_PROXY` | behind a proxy | `true` only if the proxy sets `X-Forwarded-For` |
| `CLIENT_ADDRESS_SECRET` | proxy between web and API | Random, 32 characters or more, the same in both |
| `SENTRY_DSN` | no | Sends unexpected errors to Sentry or anything that speaks its protocol. Temps sets it |
| `SENTRY_INGEST_HOST` | no | Replaces the host of `SENTRY_DSN`, if the container cannot send events to it |
| `OIDC_JWKS_URI` | no | If the container cannot reach the issuer's address |
| `OIDC_AUDIENCE`, `PORT`, `JOBS_ENABLED` | no | `tower-api`, `3000`, `true` |

The container must reach Keycloak: to read the realm's public keys and, to erase a Person, `/admin/realms/tower`.

## 3. Variables of the web

People only open the web, at `APP_URL`: it signs them in, serves the pages of clients and of administration (`/admin`) and passes `/api` on to the API. It must reach Keycloak, PostgreSQL and the API.

| Variable | Needed | Value |
|---|---|---|
| `APP_URL` | yes | `https://tower.example.com`, the same as `app_url` of the realm |
| `API_URL` | yes | Address of the API, as the web reaches it |
| `DATABASE_URL` | yes | May be the database of the API: the web only uses its own schema, `shell`, and creates it |
| `OIDC_ISSUER` | yes | The same as in the API |
| `SHELL_CLIENT_SECRET` | yes | `terraform output -raw shell_client_secret` |
| `CLIENT_ADDRESS_SECRET` | proxy between web and API | The same as in the API, if set there |
| `TRUST_PROXY` | behind a proxy | `true` only if the proxy in front sets `X-Forwarded-For` |

The API limits some requests per address. For it to see the visitor and not the web, `TRUST_PROXY` must be `true` in the API, and either nothing between them replaces `X-Forwarded-For` or both have `CLIENT_ADDRESS_SECRET`.

### Coming from a shell, web and admin

Until version 0.9 the web was three containers. Give the new one the domain of the shell and its variables (without `WEB_URL` and `ADMIN_URL`), move the `SENTRY_*` ones of web to it, change its health check to `/health` and remove the other two. The realm does not change and nobody is signed out.

### Error tracking

The web takes `SENTRY_DSN` and `SENTRY_INGEST_HOST` as the API does, with the DSN of its own project; without a DSN it sends nothing. It also reads:

| Variable | Needed | Value |
|---|---|---|
| `SENTRY_TUNNEL` | no | Path of the same domain that forwards browser events. Temps sets it; without it the browser posts to the host of `SENTRY_DSN` |
| `SENTRY_RELEASE` | no | Names the release, to match source maps. Temps sets it to the commit |

The image of the web keeps its source maps in `/app/dist`, where Temps reads them; they are not served. For another error tracker, upload that folder for the same release: a file is named `app:///dist/...` in the events.

Events carry the error, its stack and the browser, never the Person, cookies, headers or query strings (ADR 0012).

### Tracing

The web sends its traces over OTLP/HTTP (protobuf) when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, and none without it. Temps sets the variables in every deployment.

| Variable | Needed | Value |
|---|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | no | Base address of the collector; `/v1/traces` is appended |
| `OTEL_EXPORTER_OTLP_HEADERS` | if the collector asks | Such as `Authorization=Bearer%20<token>` |
| `OTEL_SERVICE_NAME`, `OTEL_SERVICE_VERSION` | no | `web`, none |

Spans say the route, method, status and duration, never the address visited, query strings, error messages or anything about the Person (ADR 0012). Health checks are not traced.

## 4. Images, migrations and start

```sh
for app in api web; do docker build -f apps/$app/Dockerfile -t tower-$app .; done
docker run --rm --env-file server.env tower-api ./tower-migrate
docker run -d --env-file server.env -p 3000:3000 tower-api
```

Run `./tower-migrate` before starting **every** release; the server never migrates by itself. The web runs the same way, with its own variables, and also listens on port 3000.

The web limits the heap of Node.js to 96 MB (`NODE_OPTIONS` in its Dockerfile). Raise it if it ends with "heap out of memory".

Health checks: `/health` in the API and in the web.

## 5. First Organization

```sh
docker run --rm --env-file server.env tower-api ./tower-create-organization \
  --name "Mirador Realty" --slug mirador --admin-email ana@example.com --locale es
```

It sends an Invitation. Its link opens the web, where the person signs in or registers, and accepts it.

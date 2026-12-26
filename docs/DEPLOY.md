# Running Tower on a server

Only the API exists so far. This guide does not depend on a hosting provider: you need somewhere to run a container, PostgreSQL 17 or 18, a mail server and a Keycloak 26.8 or later with HTTPS. For your own machine, follow [Getting started](../README.md#getting-started) instead.

## 1. Keycloak

`infra/keycloak` defines the realm: sign-up, email verification, the public client `tower-web` and `tower-user-admin`, which the API uses to delete the account of an erased Person. It is the same definition local development uses.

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
| `APP_URL` | recommended | Where the links in emails point |
| `MAIL_FROM` | recommended | `Tower <no-reply@example.com>` |
| `TRUST_PROXY` | behind a proxy | `true` only if the proxy sets `X-Forwarded-For` |
| `OIDC_JWKS_URI` | no | If the container cannot reach the issuer's address |
| `OIDC_AUDIENCE`, `PORT`, `JOBS_ENABLED` | no | `tower-api`, `3000`, `true` |

The container must reach Keycloak: to read the realm's public keys and, to erase a Person, `/admin/realms/tower`.

## 3. Image, migrations and start

```sh
docker build -f apps/api/Dockerfile -t tower-api .
docker run --rm --env-file server.env tower-api ./tower-migrate
docker run -d --env-file server.env -p 3000:3000 tower-api
```

Run `./tower-migrate` before starting **every** release; the server never migrates by itself. `GET /health` answers 200 when it is ready.

## 4. First Organization

```sh
docker run --rm --env-file server.env tower-api ./tower-create-organization \
  --name "Mirador Realty" --slug mirador --admin-email ana@example.com --locale es
```

It sends an Invitation. No app opens that link yet: sign in with `OIDC_ISSUER=... mise run dev:login` (add `http://localhost:8765/callback` to `web_redirect_uris`) and send the token of the link to `POST /invitations/accept`.

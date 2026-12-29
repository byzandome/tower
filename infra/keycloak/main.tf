# Tower's realm in Keycloak: accounts, sign-in and the clients that use them (ADR 0018, ADR 0019).
# The same definition serves local development (docker-compose.yml) and any server (docs/DEPLOY.md);
# only the variables change.
terraform {
  required_version = ">= 1.6"

  required_providers {
    keycloak = {
      source  = "keycloak/keycloak"
      version = "~> 5.10"
    }
  }
}

# The connection comes from KEYCLOAK_URL, KEYCLOAK_CLIENT_ID and KEYCLOAK_CLIENT_SECRET (or
# KEYCLOAK_USER and KEYCLOAK_PASSWORD).
provider "keycloak" {}

resource "keycloak_realm" "this" {
  realm        = var.realm
  enabled      = true
  display_name = "Tower"
  # The theme must be installed in Keycloak first (docs/DEPLOY.md).
  login_theme = var.login_theme
  email_theme = var.email_theme

  # Anyone can register: an account grants nothing until an Invitation is accepted.
  registration_allowed           = true
  registration_email_as_username = true
  login_with_email_allowed       = true
  duplicate_emails_allowed       = false
  reset_password_allowed         = true
  # Tower only accepts Invitations sent to a verified email.
  verify_email = true

  # HTTPS is required except from private networks.
  ssl_required    = "external"
  password_policy = "length(12) and notUsername"

  # People stay signed in while they come back: every renewal starts the idle time again, up to the
  # maximum. Keycloak's own defaults are 30 minutes and 10 hours.
  sso_session_idle_timeout = var.session_idle_timeout
  sso_session_max_lifespan = var.session_max_lifespan

  # Each refresh token works once, so a stolen one is detected.
  revoke_refresh_token    = true
  refresh_token_max_reuse = 0

  # Passkeys (ADR 0027): offered on the sign-in form itself, and added from the account page. An
  # empty relying party id means the host people open Keycloak on.
  web_authn_passwordless_policy {
    relying_party_entity_name     = "Tower"
    signature_algorithms          = ["ES256", "RS256"]
    discoverable_credential       = "required"
    user_verification_requirement = "required"
    passwordless_passkeys_enabled = true
  }

  internationalization {
    supported_locales = ["en", "es"]
    default_locale    = var.default_locale
  }

  smtp_server {
    host              = var.smtp_host
    port              = var.smtp_port
    from              = var.smtp_from
    from_display_name = "Tower"
    starttls          = var.smtp_starttls

    dynamic "auth" {
      for_each = var.smtp_username != "" ? [1] : []

      content {
        username = var.smtp_username
        password = var.smtp_password
      }
    }
  }

  security_defenses {
    brute_force_detection {
      permanent_lockout                = false
      max_login_failures               = 5
      failure_reset_time_seconds       = 900
      wait_increment_seconds           = 60
      max_failure_wait_seconds         = 900
      minimum_quick_login_wait_seconds = 60
    }
  }
}

# Public client with PKCE, for what cannot keep a secret: `mise run dev:login` and, later, the native
# apps. The web signs in through `tower-shell`.
resource "keycloak_openid_client" "web" {
  realm_id  = keycloak_realm.this.id
  client_id = "tower-web"
  name      = "Tower web"

  access_type                  = "PUBLIC"
  standard_flow_enabled        = true
  implicit_flow_enabled        = false
  direct_access_grants_enabled = false
  pkce_code_challenge_method   = "S256"

  valid_redirect_uris = var.web_redirect_uris
  web_origins         = var.web_origins
  # "+" = same as the redirect URIs.
  valid_post_logout_redirect_uris = ["+"]
}

# The API only accepts tokens meant for it.
resource "keycloak_openid_audience_protocol_mapper" "api" {
  realm_id  = keycloak_realm.this.id
  client_id = keycloak_openid_client.web.id
  name      = "audience-tower-api"

  included_custom_audience = "tower-api"
  add_to_access_token      = true
  add_to_id_token          = false
}

# The web shell signs people in on the server and keeps the tokens there (ADR 0020).
resource "keycloak_openid_client" "shell" {
  realm_id  = keycloak_realm.this.id
  client_id = "tower-shell"
  name      = "Tower"

  access_type                  = "CONFIDENTIAL"
  client_secret                = var.shell_client_secret
  standard_flow_enabled        = true
  implicit_flow_enabled        = false
  direct_access_grants_enabled = false
  pkce_code_challenge_method   = "S256"

  root_url                        = var.app_url
  base_url                        = "/"
  valid_redirect_uris             = ["${var.app_url}/auth/callback"]
  valid_post_logout_redirect_uris = ["${var.app_url}/"]
}

resource "keycloak_openid_audience_protocol_mapper" "shell_api" {
  realm_id  = keycloak_realm.this.id
  client_id = keycloak_openid_client.shell.id
  name      = "audience-tower-api"

  included_custom_audience = "tower-api"
  add_to_access_token      = true
  add_to_id_token          = false
}

# The API uses this client to delete the account of an erased Person. No sign-in, and a single role
# in this realm only.
resource "keycloak_openid_client" "user_admin" {
  realm_id  = keycloak_realm.this.id
  client_id = "tower-user-admin"
  name      = "User administration (service account)"

  access_type                  = "CONFIDENTIAL"
  client_secret                = var.user_admin_client_secret
  service_accounts_enabled     = true
  standard_flow_enabled        = false
  implicit_flow_enabled        = false
  direct_access_grants_enabled = false
}

data "keycloak_openid_client" "realm_management" {
  realm_id  = keycloak_realm.this.id
  client_id = "realm-management"
}

resource "keycloak_openid_client_service_account_role" "manage_users" {
  realm_id                = keycloak_realm.this.id
  service_account_user_id = keycloak_openid_client.user_admin.service_account_user_id
  client_id               = data.keycloak_openid_client.realm_management.id
  role                    = "manage-users"
}

# Keycloak 26.8+ rejects admin API tokens without the `kc-admin-api` scope. This resource is
# exclusive: it lists every default scope.
resource "keycloak_openid_client_default_scopes" "user_admin" {
  realm_id  = keycloak_realm.this.id
  client_id = keycloak_openid_client.user_admin.id

  default_scopes = ["basic", "roles", "service_account", "kc-admin-api"]
}

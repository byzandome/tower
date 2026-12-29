variable "realm" {
  description = "Technical name of the realm: the last part of OIDC_ISSUER."
  type        = string
  default     = "tower"
}

variable "default_locale" {
  description = "Language of the sign-in pages when the browser asks for neither: en or es."
  type        = string
  default     = "en"
}

variable "session_idle_timeout" {
  description = "How long a session lasts without use, as a duration (\"336h\" is 14 days)."
  type        = string
  default     = "336h"
}

variable "session_max_lifespan" {
  description = "How long a session lasts at most, however much it is used (\"720h\" is 30 days)."
  type        = string
  default     = "720h"
}

variable "web_redirect_uris" {
  description = "Where the browser may return after signing in. The default is `mise run dev:login`."
  type        = list(string)
  default     = ["http://localhost:8765/callback"]
}

variable "web_origins" {
  description = "Browser origins allowed to call Keycloak: scheme, host and port."
  type        = list(string)
  default     = ["http://localhost:8765"]
}

variable "app_url" {
  description = "The address people open, without a trailing slash: APP_URL of the shell and the API."
  type        = string
  default     = "http://localhost:3001"
}

variable "shell_client_secret" {
  description = "Secret of `tower-shell`. Null lets Keycloak generate it (recommended on a server)."
  type        = string
  default     = null
  sensitive   = true
}

variable "user_admin_client_secret" {
  description = "Secret of `tower-user-admin`. Null lets Keycloak generate it (recommended on a server)."
  type        = string
  default     = null
  sensitive   = true
}

variable "smtp_host" {
  description = "Outgoing mail server, as Keycloak reaches it. Needed: accounts verify their email."
  type        = string
}

variable "smtp_port" {
  type    = number
  default = 587
}

variable "smtp_starttls" {
  type    = bool
  default = true
}

variable "smtp_from" {
  type = string
}

variable "smtp_username" {
  description = "Empty for a server without login."
  type        = string
  default     = ""
}

variable "smtp_password" {
  description = "Pass it as TF_VAR_smtp_password. It ends up in the state."
  type        = string
  default     = ""
  sensitive   = true
}

variable "login_theme" {
  description = "Theme of the sign-in pages: \"tower\" once themes/tower is installed in Keycloak. Empty uses the default."
  type        = string
  default     = ""
}

variable "email_theme" {
  description = "Theme of the account emails: \"tower\" once themes/tower is installed in Keycloak. Empty uses the default."
  type        = string
  default     = ""
}

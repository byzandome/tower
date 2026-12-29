# Local development (docker-compose.yml). These are not secrets: this Keycloak only runs on your machine.
user_admin_client_secret = "local-development-user-admin-secret"
shell_client_secret      = "local-development-shell-secret"

# Mailpit: read the messages at http://localhost:8025.
smtp_host     = "mailpit"
smtp_port     = 1025
smtp_starttls = false
smtp_from     = "no-reply@tower.localhost"

login_theme = "tower"
email_theme = "tower"

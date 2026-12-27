output "user_admin_client_secret" {
  description = "KEYCLOAK_ADMIN_CLIENT_SECRET of the API."
  value       = keycloak_openid_client.user_admin.client_secret
  sensitive   = true
}

output "shell_client_secret" {
  description = "SHELL_CLIENT_SECRET of the shell."
  value       = keycloak_openid_client.shell.client_secret
  sensitive   = true
}

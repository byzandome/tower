# Native iOS (Swift) and Android (Kotlin) apps; Exact and Expo/React Native rejected

Mobile apps are native: SwiftUI with TCA on iOS 18+, Jetpack Compose with MVI on Android 10 (API 29)+. iOS is built first; Android follows once the API and design are stable. Push goes directly to APNs (iOS) and FCM (Android) behind a `PushProvider` port. The apps sign in with Keycloak and call the API with their own access tokens ([ADR 0018](./0018-keycloak-holds-identity.md)).

## Considered Options

- Exact (expo/exact, `.contract` language): evaluated on 2026-12-17. Its docs do not describe push notifications, secure storage, i18n, image upload or date pickers; mobile auth is only a browser-redirect grant; real-time streams are web-only beta; iOS store payloads are described as unsuitable for submission. Revisit if those are documented.
- Expo + React Native: would share TypeScript and Better Auth's Expo plugin, but the owner chose native.
- Flutter and Kotlin Multiplatform: a single UI codebase or shared logic, but a second language outside the TypeScript monorepo.

## Consequences

- Two clients to build and test; TCA adds a third-party dependency and learning curve.
- No code sharing with web: consistency comes from generated clients, design tokens and strings (ADR 0011).
- Staff screens (kitchen and valet queues, QR validation) live in the responsive admin web, so the native apps serve clients only in v1.

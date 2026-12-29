# Changelog

## [0.8.0](https://github.com/byzandome/tower/compare/api-v0.7.1...api-v0.8.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* replace credits with euros and add residential leasing ([#78](https://github.com/byzandome/tower/issues/78))

### Features

* add the screens to reserve and manage common areas ([#83](https://github.com/byzandome/tower/issues/83)) ([dfa3fb7](https://github.com/byzandome/tower/commit/dfa3fb7a62a3188cd2a871fcad218ffaaf6c0afc))
* **api:** send HTML emails in Tower's design ([#85](https://github.com/byzandome/tower/issues/85)) ([d22a756](https://github.com/byzandome/tower/commit/d22a756228f66a7b0d34ce417425a442abb916c3))
* replace credits with euros and add residential leasing ([#78](https://github.com/byzandome/tower/issues/78)) ([df093c8](https://github.com/byzandome/tower/commit/df093c8319c9c13ae89e36763fcc8329b4870f03))
* **web:** add the account page with security and data rights ([#84](https://github.com/byzandome/tower/issues/84)) ([741726d](https://github.com/byzandome/tower/commit/741726dabda3b72db1cd1d195a788e99a95573dd))

## [0.7.1](https://github.com/byzandome/tower/compare/api-v0.7.0...api-v0.7.1) (2026-12-28)


### Bug Fixes

* give the API the visitor's address through any proxy ([#63](https://github.com/byzandome/tower/issues/63)) ([4a3ec7f](https://github.com/byzandome/tower/commit/4a3ec7f3e09c116ddd68ba906589aa1acf55fae4))

## [0.7.0](https://github.com/byzandome/tower/compare/api-v0.6.0...api-v0.7.0) (2026-12-28)


### Features

* **api:** report errors to Sentry-compatible tracking ([#57](https://github.com/byzandome/tower/issues/57)) ([c3d62cb](https://github.com/byzandome/tower/commit/c3d62cbc76c7e8f663c1c4dbd454b69c4e2bbede))

## [0.6.0](https://github.com/byzandome/tower/compare/api-v0.5.0...api-v0.6.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* **api:** one initial Prisma 8 migration replaces the previous ones, so a database created before this has to be created again.
* **api:** the API only accepts Keycloak access tokens; sessions, passkeys and magic links are gone. AUTH_SECRET is now ACCESS_PASS_SECRET and OIDC_ISSUER is required.

### Features

* add the web shell with the web and admin zones ([#49](https://github.com/byzandome/tower/issues/49)) ([2f56b9f](https://github.com/byzandome/tower/commit/2f56b9fa310122dea833f60bba310b87abc86ac6))
* **api:** add the create-organization command to the image ([#47](https://github.com/byzandome/tower/issues/47)) ([14ed8cc](https://github.com/byzandome/tower/commit/14ed8cc62bc5cdd8f451209949da1102f5a65649))
* **api:** move the data layer to Prisma 8 ([#46](https://github.com/byzandome/tower/issues/46)) ([c74e057](https://github.com/byzandome/tower/commit/c74e05712053e52db6e0f6e5e1d3fe5742b0b7d0))
* **api:** run on Bun with Prisma and needle-di, without NestJS ([#41](https://github.com/byzandome/tower/issues/41)) ([5363569](https://github.com/byzandome/tower/commit/5363569393e85e2938b47b317397c4af7f2e82f5))
* **api:** sign in with Keycloak instead of Better Auth ([#45](https://github.com/byzandome/tower/issues/45)) ([c0042a6](https://github.com/byzandome/tower/commit/c0042a6d5e46bd328dd2e6c5a5f16161cb61b347))
* run Tower locally with its own Keycloak realm ([#48](https://github.com/byzandome/tower/issues/48)) ([1834727](https://github.com/byzandome/tower/commit/183472786b32309f54891b17c99269d96672e5f2))

## [0.5.0](https://github.com/byzandome/tower/compare/api-v0.4.0...api-v0.5.0) (2026-12-20)


### Features

* **api:** add data retention and scheduled purges ([#34](https://github.com/byzandome/tower/issues/34)) ([c523f60](https://github.com/byzandome/tower/commit/c523f60d0542dd656bf6f5b50a8364b9c8880bb9))
* **api:** add news and notifications ([#32](https://github.com/byzandome/tower/issues/32)) ([eeea1c9](https://github.com/byzandome/tower/commit/eeea1c9a8b00920e4062c7f2a40928c8010b234f))
* **api:** add requests and live fulfillment queues ([#31](https://github.com/byzandome/tower/issues/31)) ([7612179](https://github.com/byzandome/tower/commit/7612179b5064d0c353a1b1588f5070b5f76b1d86))
* **api:** add the dashboard and CSV reports ([#33](https://github.com/byzandome/tower/issues/33)) ([56ff647](https://github.com/byzandome/tower/commit/56ff64750b71e9bf3c88e9bcb012d63199c59433))
* **api:** identified messages in the reader's language ([#36](https://github.com/byzandome/tower/issues/36)) ([625cd47](https://github.com/byzandome/tower/commit/625cd47072f3452e26978ba3e34d035c95dcb3bc))
* **api:** rate limit the public endpoints ([#35](https://github.com/byzandome/tower/issues/35)) ([0057888](https://github.com/byzandome/tower/commit/0057888d1fd25116318d6e5431f2fc45bdd7f2b6))


### Bug Fixes

* **api:** lock the wallet before the time slot when booking ([#38](https://github.com/byzandome/tower/issues/38)) ([e8ebba8](https://github.com/byzandome/tower/commit/e8ebba8e4320ab50e9a67f26bd6c46d65aa26101))

## [0.4.0](https://github.com/byzandome/tower/compare/api-v0.3.0...api-v0.4.0) (2026-12-18)


### Features

* **api:** add access requests ([#24](https://github.com/byzandome/tower/issues/24)) ([a743aea](https://github.com/byzandome/tower/commit/a743aeaf539c44e17abd28265e78fef52edadfb4))
* **api:** add buildings, opening hours, closures and floors ([#21](https://github.com/byzandome/tower/issues/21)) ([f5dc67a](https://github.com/byzandome/tower/commit/f5dc67a83a719c1ba06d48ee18a51f4b2d01e292))
* **api:** add client accounts, members and the account owner ([#23](https://github.com/byzandome/tower/issues/23)) ([a12e063](https://github.com/byzandome/tower/commit/a12e0633203a946416d9cc824c2bc34539fd1125))
* **api:** add credits, wallets and allocations ([#30](https://github.com/byzandome/tower/issues/30)) ([624d9aa](https://github.com/byzandome/tower/commit/624d9aa8c88d574e53960a66da27e049d552f4f0))
* **api:** add data subject requests ([#27](https://github.com/byzandome/tower/issues/27)) ([813ded5](https://github.com/byzandome/tower/commit/813ded508aa55b974d5ab29bb73ed552b4b3a7f0))
* **api:** add privacy notices and consent ([#26](https://github.com/byzandome/tower/issues/26)) ([9f9158a](https://github.com/byzandome/tower/commit/9f9158ae073b6cd325d60d26f835ddf65172a7c5))
* **api:** add reservations and access passes ([#29](https://github.com/byzandome/tower/issues/29)) ([0a9b786](https://github.com/byzandome/tower/commit/0a9b786bbb18c43f808dd5c9eede49e692728a61))
* **api:** add the service catalog ([#28](https://github.com/byzandome/tower/issues/28)) ([25afda3](https://github.com/byzandome/tower/commit/25afda3cdf7e0485c8966269d964d52a7343b309))
* **api:** edit roles and assign them to members ([#25](https://github.com/byzandome/tower/issues/25)) ([1756fc3](https://github.com/byzandome/tower/commit/1756fc3e0be70ba3da7379bf9762307e11222699))

## [0.3.0](https://github.com/byzandome/tower/compare/api-v0.2.0...api-v0.3.0) (2026-12-17)


### Features

* **api:** add audit records for organization and invitation actions ([#19](https://github.com/byzandome/tower/issues/19)) ([96ebaab](https://github.com/byzandome/tower/commit/96ebaabd306384aced458165b17701853298bed7))
* **api:** add organization invitations and permission checks ([#15](https://github.com/byzandome/tower/issues/15)) ([56e6fa2](https://github.com/byzandome/tower/commit/56e6fa2271f8af8e4d81c6b005e7834a6bd9b976))

## [0.2.0](https://github.com/byzandome/tower/compare/api-v0.1.0...api-v0.2.0) (2026-12-17)


### Features

* **api:** add Better Auth with invitation-only access ([#13](https://github.com/byzandome/tower/issues/13)) ([3f43939](https://github.com/byzandome/tower/commit/3f439393706f9a33cc63ddca6236f8937237e694))
* **api:** add idempotent demo seeds and type-aware linting ([#11](https://github.com/byzandome/tower/issues/11)) ([dc205de](https://github.com/byzandome/tower/commit/dc205deb270d0d2f7723a344dda6ccdd54629395))

## [0.1.0](https://github.com/byzandome/tower/compare/api-v0.0.1...api-v0.1.0) (2026-12-17)


### Features

* **api:** add organizations baseline migration ([#3](https://github.com/byzandome/tower/issues/3)) ([92ee433](https://github.com/byzandome/tower/commit/92ee43329e8a51e409f03a92a6125c70965d6cc1))
* **contracts:** generate a typed API client from OpenAPI ([#4](https://github.com/byzandome/tower/issues/4)) ([4cdddd9](https://github.com/byzandome/tower/commit/4cdddd9ac53668f22f71f0d688eb86cfcf694610))

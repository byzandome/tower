# Changelog

## [0.10.0](https://github.com/byzandome/tower/compare/v0.9.2...v0.10.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* **web:** serve the web from one Next.js app ([#99](https://github.com/byzandome/tower/issues/99))

### Features

* **web:** send server traces over OpenTelemetry ([#103](https://github.com/byzandome/tower/issues/103)) ([8f63bec](https://github.com/byzandome/tower/commit/8f63beca1cc8d12145bb233cf8873f6cc9c4df05))
* **web:** set up Tailwind and shadcn/ui ([#104](https://github.com/byzandome/tower/issues/104)) ([4b0e0fa](https://github.com/byzandome/tower/commit/4b0e0fa4ead28e275306ea99e152f8b5486dc48a))


### Bug Fixes

* resolve the vulnerabilities reported by bun audit ([#106](https://github.com/byzandome/tower/issues/106)) ([ea1f42e](https://github.com/byzandome/tower/commit/ea1f42ead7d85fb4f16c4a823774f99f2eca89b1))
* **web:** name outgoing calls in traces and stop counting 401 as errors ([#105](https://github.com/byzandome/tower/issues/105)) ([576d780](https://github.com/byzandome/tower/commit/576d78090c8527ff7737c3254c2e29e264a75cb8))


### Code Refactoring

* **web:** serve the web from one Next.js app ([#99](https://github.com/byzandome/tower/issues/99)) ([6a4bb93](https://github.com/byzandome/tower/commit/6a4bb9369dcf853d8da1d80a18dca285b261e939))

## [0.9.2](https://github.com/byzandome/tower/compare/v0.9.1...v0.9.2) (2027-01-01)


### Bug Fixes

* write each error as one log entry ([#97](https://github.com/byzandome/tower/issues/97)) ([c6f8fd6](https://github.com/byzandome/tower/commit/c6f8fd6d9f56d1ffb3852127b922e99e295e225f))

## [0.9.1](https://github.com/byzandome/tower/compare/v0.9.0...v0.9.1) (2027-01-01)


### Bug Fixes

* **web:** let error tracking read the source maps of web and admin ([#95](https://github.com/byzandome/tower/issues/95)) ([9cbfa9a](https://github.com/byzandome/tower/commit/9cbfa9aac735dcf7b234ad0c74e86e1bd9d6db6f))

## [0.9.0](https://github.com/byzandome/tower/compare/v0.8.0...v0.9.0) (2027-01-01)


### Features

* give the apps calmer colors, a new font and a facade ([#93](https://github.com/byzandome/tower/issues/93)) ([54fb590](https://github.com/byzandome/tower/commit/54fb590a6a223c991c5ca6af099567769afc61af))
* report errors from the shell, web and admin ([#92](https://github.com/byzandome/tower/issues/92)) ([22176a0](https://github.com/byzandome/tower/commit/22176a0775ed31c0dc897e9665c91809502ac616))

# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.2] - 2026-12-07

### Changed

- Patch version bump to publish cleanly past npm's staged `0.1.1` holding placeholder (no runtime or API changes).

## [0.1.1] - 2026-12-07

### Changed

- Rename npm package to scoped `@spbeck/fetch-jsonapi` with `publishConfig.access = "public"` (no runtime or API changes).

## [0.1.0] - 2026-12-07

### Added

- Zero-dependency TypeScript JSON:API v1.1 `fetch` client (`createJsonApiClient`) with automatic `application/vnd.api+json` content negotiation, `onRequest`/`onResponse` hooks, `follow()`, and `204 No Content` handling.
- Spec-compliant query parameter builder (`buildQueryParams`, `buildQueryString`, `appendQuery`) supporting `include`, `fields`, `sort`, `filter`, `page`, and extra query params.
- Cycle-safe, DAG-friendly compound document hydration (`indexIncluded`, `lookupIncluded`, `resolveRelationship`, `hydrateResource`, `hydrateOne`, `hydrateMany`).
- Runtime document validation and typed attribute decoder support (`parseDocument`, `parseSingleDocument`, `parseCollectionDocument`, `parseErrorDocument`).
- Outbound request payload builders (`resourcePayload`, `relationshipPayload`, `resourceRef`).
- Structured error classes (`JsonApiError`, `JsonApiProtocolError`) with `fieldErrors()` JSON Pointer extraction and `byPointer` / `byParameter` / `byCode` filters.

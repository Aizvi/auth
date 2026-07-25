# @aizvi/auth

## 1.1.2

### Patch Changes

- f0fd63f: Rewrite both packages' README with detailed, beginner-friendly documentation: a full getting-started walkthrough, an explanation of the web-cookie vs mobile-token-pair flow, a complete configuration reference for every `createAuthRouter` option (including the wire-format hooks added in 1.1.0), a customization-examples section (custom envelope, extra cookies, custom code format, extra `/me` fields, post-verification hook), curl-based request/response examples for every endpoint so any client can test the API directly, guidance on writing a custom database adapter or email provider, and (for `@aizvi/auth-sqlite`) how to reuse an already-open connection, including `node:sqlite`, via `createSqliteAuthAdapter`, with additional usage examples. No code changes.

## 1.1.1

### Patch Changes

- 4758365: Fix `GET /me`'s auth guard bypassing `formatErrorResponse`/`formatSuccessResponse`. It previously ran through the standalone `authMiddleware()` helper, which hardcodes a `{ success, message }` body regardless of a consumer's `formatErrorResponse` override — the only route in the router that didn't respect the hook. The auth check is now inlined into the route handler like every other route, so a missing/invalid token on `/me` gets the same configured envelope as every other error in the router.

## 1.1.0

### Minor Changes

- 1824914: Make the router's wire format fully configurable so a consumer's existing API contract can be reproduced exactly, and let `@aizvi/auth-sqlite` plug into any already-open SQLite driver.

  `@aizvi/auth`:
  - `AuthRouterConfig` gains `formatSuccessResponse` / `formatErrorResponse` to reshape the JSON response envelope, `setAuthCookie` / `clearAuthCookie` to override how the session cookie is written (e.g. to also set a secondary non-httpOnly cookie), `mapMeUser` to shape the `GET /me` payload beyond `{ id, email }`, and `onEmailVerified` as a fire-and-forget hook after a signup code is confirmed.
  - `AuthServiceConfig` (and `AuthRouterConfig`) gain `verificationCodeLength` (default 6) and `generateVerificationCode` for full control over the verification/reset code format.
  - Fixed an off-by-one in the default code generator (`crypto.randomInt`'s upper bound is exclusive, so the previous default could never actually produce `999999`).
  - All additions are optional and default to the exact previous behavior — non-breaking.

  `@aizvi/auth-sqlite`:
  - `createSqliteAuthAdapter`, `SqlDriver`, `SqlStatement`, and `SqliteAuthAdapter` are now exported from the package's public entry points (previously internal-only). Any driver implementing `exec` / `prepare().run()/.get()` / `close()` — including Node's built-in `node:sqlite` — can be handed directly to `createSqliteAuthAdapter()` without pulling in `better-sqlite3` or `bun:sqlite`. `sqliteAdapter()` (the auto-detecting bun:sqlite/better-sqlite3 factory) is unchanged and still the zero-config option for new projects.

## 1.0.1

### Patch Changes

- d127fe9: Add npm keywords, repository, homepage, and bugs metadata for discoverability.

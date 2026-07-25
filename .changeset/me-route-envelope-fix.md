---
"@aizvi/auth": patch
---

Fix `GET /me`'s auth guard bypassing `formatErrorResponse`/`formatSuccessResponse`. It previously ran through the standalone `authMiddleware()` helper, which hardcodes a `{ success, message }` body regardless of a consumer's `formatErrorResponse` override — the only route in the router that didn't respect the hook. The auth check is now inlined into the route handler like every other route, so a missing/invalid token on `/me` gets the same configured envelope as every other error in the router.

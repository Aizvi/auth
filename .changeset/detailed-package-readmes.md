---
"@aizvi/auth": patch
"@aizvi/auth-sqlite": patch
---

Rewrite both packages' README with detailed, beginner-friendly documentation: a full getting-started walkthrough, an explanation of the web-cookie vs mobile-token-pair flow, a complete configuration reference for every `createAuthRouter` option (including the wire-format hooks added in 1.1.0), guidance on writing a custom database adapter or email provider, and — for `@aizvi/auth-sqlite` — how to reuse an already-open connection (including `node:sqlite`) via `createSqliteAuthAdapter`. No code changes.

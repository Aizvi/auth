# @aizvi/auth-postgres

## 1.1.0

### Minor Changes

- fff1c0f: Add `@aizvi/auth-postgres`, a PostgreSQL storage adapter for `@aizvi/auth`, backed by `pg`.

  `postgresAdapter({ connectionString })` opens its own connection pool and creates the `users` / `mobile_auth_sessions` tables on first use, mirroring `@aizvi/auth-sqlite`'s `sqliteAdapter()`. `createPostgresAuthAdapter(db)` works with any already-open client matching the `query(text, params) => { rows }` shape, including `pg.Pool`, `pg.Client`, and `@electric-sql/pglite`, so an existing pool can be reused instead of opening a second one. `migrate(db)` is also exported for running the migration ahead of time.

  Includes a detailed, beginner-friendly README covering quick start, reusing an existing connection, running the migration ahead of time, testing against a real Postgres with `@electric-sql/pglite` (no server needed), and using this alongside Prisma.

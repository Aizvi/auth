# Aizvi/auth-sqlite

SQLite implementation of the `@aizvi/auth` `AuthAdapter`. Creates its own `users` and
`mobile_auth_sessions` tables on first use.

The underlying driver is chosen automatically based on the runtime: `bun:sqlite` when
running under Bun, `better-sqlite3` when running under Node.js. Both are exposed through
the exact same `sqliteAdapter()` function, so no code changes are needed when switching
runtimes.

## Install

```bash
npm install @aizvi/auth @aizvi/auth-sqlite
pnpm add @aizvi/auth @aizvi/auth-sqlite
yarn add @aizvi/auth @aizvi/auth-sqlite
bun add @aizvi/auth @aizvi/auth-sqlite
```

## Usage

```ts
import { createAuthRouter } from '@aizvi/auth';
import { sqliteAdapter } from '@aizvi/auth-sqlite';

app.use(
  '/auth',
  createAuthRouter({
    adapter: sqliteAdapter({ file: './data.sqlite' }),
    mailer: myEmailSender,
    jwtSecret: process.env.JWT_SECRET!,
  })
);
```

The file is created automatically (including parent directories) if it doesn't
already exist, with `journal_mode = WAL` and `foreign_keys = ON` set.

## Code of Conduct

See [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

## License

MIT (see [license.txt](./license.txt))

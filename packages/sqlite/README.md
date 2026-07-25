# @aizvi/auth-sqlite

A SQLite storage adapter for [`@aizvi/auth`](https://www.npmjs.com/package/@aizvi/auth).
Point it at a `.sqlite` file (or a database connection you already have) and
your auth system has somewhere to store users and sessions — no separate
database server needed.

It creates its own `users` and `mobile_auth_sessions` tables the first time
it runs, and never touches anything else in your database.

## Install

```bash
npm install @aizvi/auth @aizvi/auth-sqlite
pnpm add @aizvi/auth @aizvi/auth-sqlite
yarn add @aizvi/auth @aizvi/auth-sqlite
bun add @aizvi/auth @aizvi/auth-sqlite
```

## Quick start

The easiest way to use this package: give it a file path, and it opens (or
creates) the database for you.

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

The file — and any missing parent directories — is created automatically if
it doesn't already exist, with `journal_mode = WAL` and `foreign_keys = ON`
set for you.

### Which driver does this use?

`sqliteAdapter()` picks the right driver automatically based on where your
code is running, so you never have to think about it:

- Running under **Bun** → uses Bun's built-in [`bun:sqlite`](https://bun.sh/docs/api/sqlite).
- Running under **Node.js** → uses [`better-sqlite3`](https://github.com/WiseLibs/better-sqlite3).

Same function, same behavior, either way — nothing in your code needs to
change if you switch runtimes.

## Already have a SQLite connection? Use that instead

If your app already opens its own SQLite connection — for example with
Node's built-in [`node:sqlite`](https://nodejs.org/api/sqlite.html), or a
`better-sqlite3` instance configured with your own options — you don't need
`sqliteAdapter()` to open a second one. Hand your existing connection
straight to `createSqliteAuthAdapter()` instead:

```ts
import { DatabaseSync } from 'node:sqlite';
import { createAuthRouter } from '@aizvi/auth';
import { createSqliteAuthAdapter } from '@aizvi/auth-sqlite';

const db = new DatabaseSync('./data.sqlite'); // the connection your app already uses
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

app.use(
  '/auth',
  createAuthRouter({
    adapter: createSqliteAuthAdapter(db),
    mailer: myEmailSender,
    jwtSecret: process.env.JWT_SECRET!,
  })
);
```

This works with **any** driver that can `exec()` SQL, `prepare()` a
statement, and `run()`/`get()` it — which covers `node:sqlite`,
`better-sqlite3`, and `bun:sqlite` — so you only ever have one open
connection to your database, shared between your auth tables and everything
else your app stores.

If you're adding auth to an app that already has its own `users` table with
the same columns this package expects (see [Schema](#schema) below),
`createSqliteAuthAdapter()` will simply use it as-is — it only creates the
tables if they don't already exist.

## Schema

On first use, this creates:

```sql
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  is_verified INTEGER NOT NULL DEFAULT 0,
  verification_code TEXT,
  verification_expires TEXT,
  reset_code TEXT,
  reset_expires TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mobile_auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  refresh_token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

Only the SHA-256 hash of a refresh token is ever stored — never the raw
token itself.

## API

### `sqliteAdapter(options)`

| Option | Required | Description |
| ------ | -------- | ----------- |
| `file` | yes      | Path to the SQLite file. Created automatically, including parent directories, if it doesn't exist. |

Returns an adapter ready to pass to `createAuthRouter`. Also has a
`.close()` method if you need to close the connection manually (most apps
never need to call this).

### `createSqliteAuthAdapter(db)`

Takes an already-open database connection (anything implementing `exec`,
`prepare().run()/.get()`, and `close()` — see [`src/driver.ts`](./src/driver.ts)
for the exact minimal interface) and returns the same kind of adapter.

### `migrate(db)`

Runs the table-creation step on its own, if you want to control exactly
when it happens rather than letting `sqliteAdapter`/`createSqliteAuthAdapter`
run it for you automatically.

## Code of Conduct

See [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

## License

MIT (see [license.txt](./license.txt))

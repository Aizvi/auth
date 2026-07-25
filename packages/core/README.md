# @aizvi/auth

A complete, ready-to-use auth system for a Node.js backend — signup, email
verification, login, password reset, and sessions for both web and mobile
apps — without locking you into a specific database or frontend framework.

You get an [Express](https://expressjs.com/) router that handles all the
HTTP endpoints. You bring two small things: something that saves/reads users
(a database adapter) and something that sends emails (a mailer). Everything
else — password hashing, JWTs, cookies, refresh token rotation, verification
codes — is handled for you.

## Who this is for

- You're building a backend in Node.js (Express) and don't want to write
  signup/login/password-reset from scratch again.
- You want the **same auth logic to work for both your website and your
  mobile app** — this package handles both out of the box.
- You don't want to be locked into one database. Postgres, MySQL, SQLite,
  MongoDB — anything works, as long as you (or someone else) has written a
  small adapter for it. A ready-made SQLite adapter is available as
  [`@aizvi/auth-sqlite`](https://www.npmjs.com/package/@aizvi/auth-sqlite).
- Your frontend can be anything — React, Vue, Angular, Next.js, a mobile app
  — because it never talks to this package directly. It just calls plain
  HTTP endpoints like `POST /auth/login` with `fetch`.

## Install

```bash
npm install @aizvi/auth express
pnpm add @aizvi/auth express
yarn add @aizvi/auth express
bun add @aizvi/auth express
```

`express` is a peer dependency — you need it in your project already (or
install it alongside).

## Getting started

This example uses [`@aizvi/auth-sqlite`](https://www.npmjs.com/package/@aizvi/auth-sqlite)
for storage and [Nodemailer](https://nodemailer.com/) for email, but you can
swap either one out — see [Bring your own database](#bring-your-own-database)
and [Bring your own email provider](#bring-your-own-email-provider) below.

```bash
npm install @aizvi/auth @aizvi/auth-sqlite express nodemailer
```

```ts
import express from 'express';
import nodemailer from 'nodemailer';
import { createAuthRouter } from '@aizvi/auth';
import { sqliteAdapter } from '@aizvi/auth-sqlite';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: 587,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
});

const app = express();
app.use(express.json());

app.use(
  '/auth',
  createAuthRouter({
    // Where users and sessions are stored — swap this for your own database.
    adapter: sqliteAdapter({ file: './data.sqlite' }),

    // How verification and password-reset codes get emailed — swap this for
    // your own provider (Resend, SendGrid, SES, ...).
    mailer: {
      async sendVerificationEmail(email, code) {
        await transporter.sendMail({
          to: email,
          subject: 'Verify your account',
          text: `Your verification code is ${code}`,
        });
      },
      async sendPasswordResetEmail(email, code) {
        await transporter.sendMail({
          to: email,
          subject: 'Reset your password',
          text: `Your password reset code is ${code}`,
        });
      },
    },

    // A long, random secret used to sign sessions. Keep this in an
    // environment variable, never commit it.
    jwtSecret: process.env.JWT_SECRET!,
  })
);

app.listen(3000, () => console.log('Listening on http://localhost:3000'));
```

That's it — your app now has working `/auth/signup`, `/auth/login`,
`/auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password`,
`/auth/reset-password`, `/auth/me`, `/auth/refresh`, and `/auth/logout`
endpoints.

## How web and mobile clients differ

The same endpoints serve both kinds of client — the router decides how to
respond based on one request header:

- **Web** (a browser, no special header): the session is stored in an
  **httpOnly cookie**, so client-side JavaScript never touches the token
  directly. This is the safer default for browsers.
- **Mobile** (send the header `X-Client-Type: mobile`): instead of a cookie,
  the response body includes `{ accessToken, refreshToken }` in its `data`.
  Your app stores these itself (e.g. in secure storage) and sends the access
  token back as `Authorization: Bearer <accessToken>` on future requests. The
  access token is short-lived (15 minutes by default); when it expires, call
  `/auth/refresh` with the refresh token to get a new pair. Each refresh
  token can only be used once — using it issues a brand new pair and
  invalidates the old one, so a stolen, already-used token is worthless.

**Example — web login (from a browser):**

```js
const res = await fetch('/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include', // send/receive the session cookie
  body: JSON.stringify({ email, password }),
});
const { data } = await res.json(); // { user: { id, email } }
```

**Example — mobile login (from a mobile app):**

```js
const res = await fetch('https://your-api.com/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Client-Type': 'mobile' },
  body: JSON.stringify({ email, password }),
});
const { data } = await res.json(); // { user, accessToken, refreshToken }
// Save data.accessToken and data.refreshToken securely on the device.
```

## API routes

All routes are mounted under whatever path you choose (`/auth` in the
examples above).

| Method | Path                   | What it does                                                                   |
| ------ | ---------------------- | ------------------------------------------------------------------------------- |
| POST   | `/signup`              | Creates an account and emails a verification code.                              |
| POST   | `/verify-email`        | Confirms a verification code and marks the account verified. Signs the user in. |
| POST   | `/resend-verification` | Sends a new verification code (rate-limited by `verificationCodeCooldownSeconds`). |
| POST   | `/login`               | Signs in with email and password.                                               |
| POST   | `/refresh`             | Exchanges a mobile refresh token for a new access + refresh token pair.         |
| POST   | `/forgot-password`     | Emails a password reset code, if the account exists.                            |
| POST   | `/reset-password`      | Sets a new password using a reset code.                                         |
| GET    | `/me`                  | Returns the signed-in user. Requires a valid session.                           |
| POST   | `/logout`              | Signs out and invalidates the refresh token, if one was provided.               |

Every error response includes a message describing what went wrong (for
example, "Invalid email or password" or "Please wait 42 seconds before
requesting another verification code").

## Configuration reference

`createAuthRouter(config)` accepts:

| Option                            | Required | Default                        | What it controls |
| ---------------------------------- | -------- | ------------------------------- | ----------------- |
| `adapter`                          | yes      | —                                | Your database adapter — see [Bring your own database](#bring-your-own-database). |
| `mailer`                           | yes      | —                                | Your email sender — see [Bring your own email provider](#bring-your-own-email-provider). |
| `jwtSecret`                        | yes      | —                                | Secret used to sign session/access tokens. |
| `cookieName`                       | no       | `"auth_token"`                   | Name of the web session cookie. |
| `cookieSecure`                     | no       | `true` in production             | Whether the cookie requires HTTPS. |
| `cookieSameSite`                   | no       | `"Lax"`                          | Cookie `SameSite` attribute (`"Lax"`, `"Strict"`, or `"None"`). |
| `webTokenExpiresIn`                | no       | `"7d"`                           | How long a web session lasts. |
| `accessTokenExpiresIn`             | no       | `"15m"`                          | How long a mobile access token lasts before it needs refreshing. |
| `refreshTokenDays`                 | no       | `90`                             | How many days a mobile refresh token stays valid if unused. |
| `verificationCodeCooldownSeconds`  | no       | `60`                             | Minimum time between resend requests for the same account. |
| `verificationCodeExpiryMinutes`    | no       | `15`                             | How long a verification/reset code stays valid. |
| `verificationCodeLength`           | no       | `6`                              | Digits in a generated code. Ignored if `generateVerificationCode` is set. |
| `generateVerificationCode`         | no       | a random numeric code generator  | Supply your own function (`() => string`) for full control over the code format. |
| `formatSuccessResponse`            | no       | `{ success: true, message, data }` | Reshape every successful JSON response. Receives `(statusCode, message, data)`. |
| `formatErrorResponse`              | no       | `{ success: false, message, code }` | Reshape every error JSON response. Receives `(statusCode, message, code)`. |
| `setAuthCookie` / `clearAuthCookie`| no       | a single httpOnly cookie          | Override exactly how the web session cookie is written/cleared — useful if you also want a second, non-httpOnly "logged in" hint cookie your frontend can read. |
| `mapMeUser`                        | no       | `{ id, email }`                  | Add extra fields (e.g. `isVerified`, `createdAt`, a display name) to what `GET /me` returns. |
| `onEmailVerified`                  | no       | —                                | A function called after a signup code is confirmed for the first time — handy for sending yourself a "new user" notification. Never blocks or fails the response. |

The last five options exist so this package can match **any** existing API
contract exactly — useful if you're migrating an app that already has its
own response format, cookie scheme, or `/me` shape and you don't want to
change your frontend at all.

**Example — matching an existing API's response envelope:**

```ts
createAuthRouter({
  adapter,
  mailer,
  jwtSecret: process.env.JWT_SECRET!,
  formatSuccessResponse: (statusCode, message, data) => ({
    status: statusCode,
    ok: true,
    message,
    data,
  }),
  formatErrorResponse: (statusCode, message, code) => ({
    status: statusCode,
    ok: false,
    message,
    code,
  }),
});
```

## Bring your own database

This package never talks to a database directly — you give it an `adapter`
object that knows how to read and write users and sessions. Implement the
`AuthAdapter` interface:

```ts
interface AuthAdapter {
  findUserByEmail(email: string): Promise<User | null>;
  findUserById(id: string): Promise<User | null>;
  createUser(data: CreateUserInput): Promise<User>;
  updateUser(id: string, patch: Partial<Omit<User, 'id'>>): Promise<void>;
  createRefreshSession(data: CreateRefreshSessionInput): Promise<void>;
  findRefreshSession(tokenHash: string): Promise<RefreshSession | null>;
  revokeRefreshSession(tokenHash: string): Promise<void>;
}
```

All the types referenced above (`User`, `CreateUserInput`,
`CreateRefreshSessionInput`, `RefreshSession`) are exported from this
package. See [`src/types.ts`](./src/types.ts) for the exact shapes.

Already available:

- **[`@aizvi/auth-sqlite`](https://www.npmjs.com/package/@aizvi/auth-sqlite)**
  — SQLite, including support for Node's built-in `node:sqlite`, so you can
  point it at a database connection you already have.

Writing your own adapter for Postgres, MySQL, MongoDB, or anything else is
usually a small, focused piece of code — a handful of queries mapped onto
the interface above.

## Bring your own email provider

Same idea — implement `EmailSender`:

```ts
interface EmailSender {
  sendVerificationEmail(email: string, code: string): Promise<void>;
  sendPasswordResetEmail(email: string, code: string): Promise<void>;
}
```

Wire it up to whatever you already use to send email — Nodemailer, Resend,
SendGrid, Amazon SES, Postmark, or anything else that can send a plain email.

## Protecting your own routes

Everything you need to check "is this request authenticated?" is exported,
so you can protect routes outside of the auth router itself:

```ts
import { authMiddleware } from '@aizvi/auth';

app.get(
  '/profile',
  authMiddleware(process.env.JWT_SECRET!, 'auth_token'), // (jwtSecret, cookieName)
  (req, res) => {
    res.json({ userId: (req as any).user.id });
  }
);
```

It checks the same cookie or `Authorization: Bearer` header the router
itself uses, and responds `401` if the request isn't authenticated.

If you're customizing `formatErrorResponse` and want your own routes' `401`s
to use that exact same shape, build the check yourself from the lower-level
pieces this package also exports — `getAuthCookie` and `verifyToken` — the
same way `authMiddleware` does internally.

## Errors

Anything this package rejects with is an instance of `AuthError`, which has
`.status` (an HTTP status code), `.message`, and an optional `.code` (for
example `"EMAIL_NOT_VERIFIED"` on a login attempt with an unverified
account). If you're using `createAuthService` directly (see below) instead
of the router, catch `AuthError` to handle these the same way the router
does internally.

## Using the core logic without Express

If you're not using Express, or want to expose this over a different
transport (GraphQL, tRPC, a CLI, ...), use `createAuthService` directly — it
has no dependency on Express at all:

```ts
import { createAuthService } from '@aizvi/auth';

const auth = createAuthService({
  adapter,
  mailer,
  jwtSecret: process.env.JWT_SECRET!,
  webTokenExpiresIn: '7d',
  accessTokenExpiresIn: '15m',
  refreshTokenDays: 90,
  verificationCodeCooldownSeconds: 60,
  verificationCodeExpiryMinutes: 15,
});

await auth.signup({ email, password });
await auth.login({ email, password });
// ...and so on — the same operations the router's endpoints call internally.
```

## TypeScript

Written in TypeScript; type definitions are included, no `@types` package
needed. Works from plain JavaScript too.

## Code of Conduct

See [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

## License

MIT (see [license.txt](./license.txt))

# Aizvi/Auth

Framework-agnostic, database-agnostic auth core. Provides an Express router with
signup, email verification, login, password reset, and JWT sessions for both
web (httpOnly cookie) and mobile (access token plus rotating refresh token) clients.

This package never talks to a database or a mail provider directly. You supply
an `AuthAdapter` (storage) and an `EmailSender` (mail).

## Install

```bash
npm install @aizvi/auth express
pnpm add @aizvi/auth express
yarn add @aizvi/auth express
bun add @aizvi/auth express
```

## Usage

```ts
import express from 'express';
import { createAuthRouter } from '@aizvi/auth';
import { sqliteAdapter } from '@aizvi/auth-sqlite'; // or your own AuthAdapter

const app = express();
app.use(express.json());

app.use(
  '/auth',
  createAuthRouter({
    adapter: sqliteAdapter({ file: './data.sqlite' }),
    mailer: {
      async sendVerificationEmail(email, code) {
        /* send via your provider */
      },
      async sendPasswordResetEmail(email, code) {
        /* send via your provider */
      },
    },
    jwtSecret: process.env.JWT_SECRET!,
  })
);

app.listen(3000);
```

## API routes

| Method | Path                   | Description                                                                    |
| ------ | ---------------------- | ------------------------------------------------------------------------------ |
| POST   | `/signup`              | Creates an account and sends a verification code by email.                     |
| POST   | `/verify-email`        | Confirms a verification code and marks the account verified.                   |
| POST   | `/resend-verification` | Sends a new verification code, subject to a cooldown.                          |
| POST   | `/login`               | Signs in with email and password.                                              |
| POST   | `/refresh`             | Rotates a mobile refresh token and issues a new access and refresh token pair. |
| POST   | `/forgot-password`     | Sends a password reset code by email.                                          |
| POST   | `/reset-password`      | Resets the password using a reset code.                                        |
| GET    | `/me`                  | Returns the currently authenticated user. Requires authentication.             |
| POST   | `/logout`              | Signs out and revokes the refresh token if one is provided.                    |

Web clients (no special header) receive an httpOnly session cookie. Clients sending
`X-Client-Type: mobile` receive `{ accessToken, refreshToken }` in the JSON response body
instead.

## Writing your own storage adapter

Implement `AuthAdapter` (see [`src/types.ts`](./src/types.ts)) against whatever database
you use. See `@aizvi/auth-sqlite` for a reference implementation.

## Using the middleware standalone

```ts
import { authMiddleware } from '@aizvi/auth';

app.get('/profile', authMiddleware(process.env.JWT_SECRET!, 'auth_token'), (req, res) => {
  res.json({ userId: (req as any).user.id });
});
```

## Code of Conduct

See [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

## License

MIT (see [license.txt](./license.txt))

# Kotona

Kotona ("at home" in Finnish) is a shared household app for people who live together: shared shopping lists, chores and costs, updated live on everyone's phone.

**Status:** milestones 1 to 5 of 6 are done (accounts, households and invite links, a live shopping list, rotating chores, shared costs with settle-up). See the [roadmap](#roadmap).

## Stack

TypeScript everywhere: React (Vite) for the front end, Node.js with Express for the API, PostgreSQL through Prisma, and Zod schemas shared between the two. Tests use Vitest and Supertest, and GitHub Actions runs them on every push.

[docs/tech-choices.md](docs/tech-choices.md) explains each choice and the alternatives.

## Run it locally

You need Node.js 24 or later and Docker.

```bash
npm run setup                     # install packages and generate the database client
npm run db:up                     # start PostgreSQL in Docker (port 5433)
cp apps/api/.env.example apps/api/.env
npm run db:deploy --workspace @kotona/api   # create the tables
npm run dev                       # API on :3000, web app on http://localhost:5173
```

Run the checks:

```bash
npm run typecheck
npm test                          # uses a separate kotona_test database
```

## Layout

```
apps/
  api/        Express API: routes, sessions, Prisma schema and migrations, tests
  web/        React app (Vite)
packages/
  shared/     Zod schemas and types used by both apps
docs/         design notes
```

## How sign-in works

- Passwords are hashed with **Argon2id**; the plain password is never stored.
- Logging in creates a **session**: a random 256-bit token goes to the browser in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production). The database stores only a SHA-256 hash of the token, so a leaked database can't be used to sign in.
- Logging out deletes the session on the server, so an old cookie stops working at once.
- A wrong password and an unknown email give the same answer and take the same time, so nobody can find out which emails have accounts.
- Every request body is checked with Zod. The same schemas run in the browser, so form errors appear before anything is sent.

## Roadmap

1. ✅ Accounts: sign up, log in, log out, sessions, CI
2. ✅ Households: create one, invite flatmates by link, roles, login rate limiting
3. ✅ Shopping lists that update live (Socket.IO)
4. ✅ Chores that rotate between members
5. ✅ Shared costs: balances and the fewest payments to settle up
6. Polish: installable on phones, end-to-end tests, live demo

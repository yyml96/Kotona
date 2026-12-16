# Kotona — working notes

Shared household app (shopping lists, chores, shared costs) by Ye Yint Myint Lwin, built as a portfolio project for software developer job applications. Public repo: github.com/yyml96/Kotona.

The user wants to be able to explain every part in interviews: explain the reasoning behind choices as you build, and record new tech choices with their alternatives in `docs/tech-choices.md`.

## Commands

Node and npm live in `/usr/local/bin`, which isn't on the sandbox PATH: start commands with `export PATH=/usr/local/bin:$PATH`. Docker CLI: `export PATH=/Applications/Docker.app/Contents/Resources/bin:$PATH`.

```bash
npm run db:up                                  # Postgres 16 in Docker, host port 5433 (dbs: kotona, kotona_test)
npm run db:migrate --workspace @kotona/api     # after editing prisma/schema.prisma (runs prisma migrate dev)
npm run db:generate --workspace @kotona/api    # regenerate the Prisma client (src/generated, git-ignored)
npm run typecheck
npm test                                       # API tests run against kotona_test
npm run build --workspace @kotona/web
```

- Preview servers: `.claude/launch.json` has `kotona-api` (port 3000) and `kotona-web` (port 5173, proxies `/api` to 3000).
- The `gh` CLI isn't installed and the GitHub connector doesn't connect. `git push` works (token in the macOS keychain, with `workflow` scope). Check CI with the public API: `curl -s https://api.github.com/repos/yyml96/Kotona/actions/runs?per_page=1`.

## Layout

npm workspaces monorepo (not pnpm: Node 26 has no corepack).

- `apps/api`: Express 5, TypeScript run with `tsx`. `src/app.ts` builds the app (error handler turns `ZodError` and `HttpError` into JSON `{error, fields}`), `src/sessions.ts` (session cookie `kotona_session`, SHA-256 token hash in the DB, `requireUser` guard), `src/routes/auth.ts` (signup, login, logout, me), `src/routes/households.ts` and `src/routes/invites.ts`, `src/access.ts` (`requireMember` and `requireAdmin` guards; outsiders get 404; member changes lock the household row), `src/rate-limit.ts` (login limits, in memory), `src/tokens.ts` (random tokens, stored only as SHA-256 hashes), `src/routes/items.ts` (shopping list, mounted under `/api/households/:householdId/items`), `src/routes/chores.ts` and `src/chores.ts` (rotating chores: rotation rules as pure functions, due dates as Postgres `DATE` handled at UTC midnight, `turn` counter + row lock so Done counts once; leaving a household hands turns on via `handOverChores`), `src/routes/costs.ts`, `src/costs.ts` (balances via GROUP BY, `assertSettled`) and `src/settle.ts` (fewest payments: exact bitmask DP up to 16 people, greedy above). Money is Int cents; money writes take `withHouseholdLock`; members can't leave with a non-zero balance and expenses involving former members can't be deleted. `src/realtime.ts` (Socket.IO on the same HTTP server: cookie auth on the handshake, rooms `household:<id>`, `user:<id>`, `session:<hash>`; routes call it after saving). Changes always go through REST; sockets only push events (typed in `@kotona/shared`). Prisma 7 with the `@prisma/adapter-pg` driver adapter; config is `prisma7.config.ts`, schema `prisma/schema.prisma`. Tests: Vitest + Supertest in `test/`, tables truncated before each test; `startRealtime()` in `test/helpers.ts` runs a real Socket.IO server for the socket tests.
- `apps/web`: React 19, Vite 8, React Router, plain CSS in `src/index.css` (warm palette, accent `#c2552d`, light and dark via `prefers-color-scheme`). `src/api.ts` is the fetch wrapper, `src/auth.tsx` the auth context, `src/next.ts` checks `?next=` redirects so only paths on this site are allowed. `src/socket.ts` is the one shared Socket.IO client. `src/live.ts` has `useLiveHousehold` (join room, load, re-sync on reconnect) used by every live tab. Pages: Home (households list), HouseholdLayout (name + tabs) with ShoppingPage (index), ChoresPage (`chores`), CostsPage (`costs`) and MembersPage (`members`), InvitePage (`/invite/:token`, works signed out). Vite proxies `/socket.io` with `ws: true`.
- After `db:migrate`, also run `db:generate`: Prisma 7's `migrate dev` doesn't regenerate the client.
- `packages/shared`: Zod 4 schemas and types used by both apps (source `.ts`, no build step).
- Versions are new (TypeScript 7, Prisma 7, Zod 4, React Router 8, Express 5): check the installed package's types or docs instead of assuming older APIs.
- npm 11 blocks dependency install scripts by default. Prisma still works without them.

## Roadmap

1. ✅ Accounts: sign up, log in, log out, sessions, CI
2. ✅ Households: create one, invite flatmates by link, roles, login rate limiting
3. ✅ Shopping lists that update live (Socket.IO, one room per household)
4. ✅ Chores that rotate between members
5. ✅ Shared costs: balances and the fewest payments to settle up
6. Polish: installable on phones (PWA), Playwright end-to-end tests, deploy (Render), README screenshots, then a project card on both copies of the user's portfolio site (that work happens in `~/Desktop/webiste`, which has its own CLAUDE.md)

## Rules

- **Git**: commit and push only when asked. Commits end with a Co-Authored-By line.
- **Credentials**: never type passwords or tokens for the user. Test accounts in the local dev database are fine; don't repeat their passwords in chat.
- Keep each milestone working and tested before moving on: API tests for every route, including permission checks (a user must never see another household's data).

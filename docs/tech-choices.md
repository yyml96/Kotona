# Tech choices for Kotona

Kotona is a shared household app: shopping lists, chores and shared costs for people who live together. This page explains what each part is built with, why, and what else could have been used. It's written so I can explain every choice in an interview.

## The shape of the app

```
Phone / browser  ──HTTP + WebSocket──▶  API server  ──SQL──▶  PostgreSQL
  (React app)                            (Node.js)
```

The front end and the API are separate programs in one repository (a "monorepo"). That's the most common setup in job ads, and it makes the boundary between front end and back end easy to show.

## Language: TypeScript everywhere

**Why:** one language for the front end and the back end, so the types for a "Chore" or an "Expense" are written once and shared. The compiler catches many mistakes before the code runs. TypeScript is the most requested language in Finnish and EU web developer ads.

**Alternatives:**
- **Plain JavaScript**: less setup, but you lose type checking, and employers expect TypeScript now.
- **Python back end (FastAPI or Django) with a TypeScript front end**: a good fit too, and close to my Odoo work. But that's two languages and no shared types. The Odoo upgrade checker project already shows Python.
- **C# (.NET) or Java (Spring)**: strong in large companies and banks, but heavier to set up for a small project.

## Front end: React with Vite

**Why:** React is the most used UI library by a wide margin, so it's the safest skill to show. Vite is the standard way to start a React project today: it's fast and has little configuration.

**Alternatives:**
- **Next.js**: React plus server rendering and built-in API routes. Great for public sites that need SEO. Kotona sits behind a login, so SEO doesn't matter, and a separate API shows back-end skills more clearly.
- **Vue or Svelte**: simpler and well liked, but there are fewer jobs that ask for them.
- **Angular**: common in big companies, but more verbose for a project this size.
- **Odoo's OWL**: only useful inside Odoo.

## API server: Node.js with Express

**Why:** Express is the best-known Node web framework. It's small, so every part (routing, validation, error handling, auth) is code I write and can explain, rather than framework magic.

**Alternatives:**
- **Fastify**: faster and has built-in schema validation. A good choice too: it's easy to switch to later because the ideas are the same.
- **NestJS**: structured like Angular or Spring, with decorators and dependency injection. Good for large teams, but a lot of ceremony for a small app.
- **Hono**: very light, good for serverless or edge hosting. Newer and less common in ads.

## Database: PostgreSQL

**Why:** household data is relational: users belong to households, and expenses are split between members. Postgres handles that well, it's free, and it's the most used open-source database (Odoo runs on it too).

**Alternatives:**
- **MySQL or MariaDB**: also fine. Postgres has better JSON support and stricter defaults.
- **SQLite**: zero setup, but weaker for several users writing at once, and less like a production setup.
- **MongoDB**: document storage. Balances and splits need joins and transactions, which are harder there.
- **Firebase or Supabase**: hosted back ends that would do much of the work for me, which means less to show.

## Talking to the database: Prisma

**Why:** you define the tables in one schema file. Prisma generates typed TypeScript code from it and creates migration files for every change. Mistakes like a wrong column name fail at compile time.

**Alternatives:**
- **Drizzle**: newer and closer to raw SQL. Lighter, growing fast.
- **Knex or plain SQL with `pg`**: full control, but no generated types.
- **TypeORM**: older, decorator-based, known for more bugs.

## Live updates: Socket.IO (WebSockets)

**Why:** when one flatmate ticks off "milk", it should disappear from everyone's list without a refresh. WebSockets keep a connection open so the server can push changes. Socket.IO adds automatic reconnecting and "rooms" (one per household).

**Alternatives:**
- **Plain WebSockets (`ws`)**: fewer features, more code to write.
- **Server-Sent Events**: simpler, but only works from server to client.
- **Polling** (asking the server every few seconds): easy, but slow and wasteful.
- **Hosted services (Pusher, Ably, Supabase Realtime)**: no server work, but less to show and a monthly cost later.

### How the live shopping list is wired

**Changes go through REST, and the socket only announces them.** Adding or ticking an item is an ordinary `POST` or `PATCH`. The route checks the input and the user's membership, saves the change, and then pushes an `item:saved` event to the household's room. So there's one place for validation and permissions, and Supertest tests cover all of it. Sending changes over the socket instead would mean writing auth and validation twice, and those paths are harder to test.

**Rooms and access:**
- The WebSocket handshake is an ordinary same-origin HTTP request, so the browser sends the session cookie with it. The server looks up the session exactly as the REST routes do, so no separate token is needed.
- A socket joins `household:<id>` only after the server checks membership, using the same "not found" answer outsiders get from REST.
- Each socket is also in `user:<id>` and `session:<hash>` rooms. Removing someone takes all their tabs out of the household room at once, and logging out disconnects that login's sockets.
- The events are typed (`ServerToClientEvents` and `ClientToServerEvents` in `@kotona/shared`), so a typo in an event name fails the build on both sides.

**Not losing updates:**
- When the page opens, it joins the room first and loads the list second. In the other order, a change made between the two would be lost.
- Rooms don't survive a reconnect, so every reconnect joins again and loads the list again. That picks up anything that changed while the phone was offline.
- The same item can arrive twice (as the HTTP answer and as an event), or out of order. Each item has an `updatedAt`, and the page keeps the newer copy.
- Ticking an item updates the screen immediately and is undone if the server says no (an "optimistic update"). Adding an item waits for the server, which is quick, so nothing appears and then vanishes.

**Alternatives considered:**
- **Socket.IO's "connection state recovery"**: it replays missed events after a short disconnect. Re-loading the list is simpler and also works after long disconnects or a server restart.
- **Several named lists per household** (Lidl, Alko): one more table and screen. Left out to keep the milestone small; easy to add later.
- **A Redis adapter for Socket.IO**: needed once there's more than one server process, so that an event sent on one reaches sockets on the others. Kotona runs one process.

## Login: sessions in a secure cookie

**Why:** passwords are hashed with Argon2, the current recommended hashing algorithm. After login the server stores a session and gives the browser an `httpOnly` cookie that JavaScript can't read, which protects against token theft through XSS (attacks that inject scripts into the page). Logging out removes the session on the server, so it ends at once.

**Alternatives:**
- **JWT (JSON Web Tokens)**: popular, and no session lookup needed. But a JWT can't be cancelled before it expires, and storing it in `localStorage` exposes it to XSS. Often used where sessions would be simpler.
- **Auth services (Auth0, Clerk, Supabase Auth)**: quicker and safer for a real business, but they hide what an interviewer wants to hear me explain.
- **"Sign in with Google" (OAuth)**: could be added later on top of sessions.

## Households, roles and invite links

**How it's stored:** a `Membership` table links users to households and holds each person's role. A person can belong to more than one household (a flat and a summer cottage), and the composite primary key `(householdId, userId)` stops anyone joining twice.

**Roles:** two of them, `ADMIN` and `MEMBER`. Admins rename the household, make invite links, change roles and remove people. Members can see everything and leave. There can be several admins, but never zero: demoting or removing the last admin is refused, and when the last person leaves, the household is deleted.

**Keeping data private:** every household route runs a `requireMember` check first. To someone outside the household, every household route answers 404, never 403, because a 403 would confirm that the household exists. The tests try every route as an outsider.

**The "at least one admin" rule and race conditions:** checking "is there another admin?" and then demoting isn't safe on its own. Two admins demoting each other at the same moment could both pass the check. So role changes and removals run in a transaction that first locks the household row (`SELECT … FOR UPDATE`), which makes those changes take turns. A test sends both requests at once. Without the lock it fails every time; with the lock it passes.

**Invite links:** a random 32-byte token in the URL (`/invite/<token>`). The database stores only its SHA-256 hash, like sessions, so a leaked database can't be used to join households. Links work for 7 days for anyone who has them, and admins can cancel them. A link isn't tied to one email address, because flatmates share links in group chats. Anyone with the link can see the household's name before signing up; the token itself is the secret.

**Alternatives:**
- **Email invitations** (one person, one email, one-time code): tighter control, but they need an email service, and flatmates usually share links in a group chat anyway.
- **A short join code** (like "K7P-2QX"): easy to type, but easy to guess unless it expires quickly and attempts are rate limited.
- **A role/permission library (CASL, Casbin)**: worth it with many roles and rules. With two roles, a few lines of middleware are easier to read and test.
- **Postgres Row-Level Security**: the database itself filters rows by user. Very strong, but awkward with Prisma and harder to explain than one guard function.
- **Serializable transactions** instead of a row lock: Postgres would detect the conflict and abort one transaction, but then the app has to retry. The lock is simpler here.

## Login rate limiting: express-rate-limit

**Why:** without a limit, anyone can try passwords as fast as the server answers. Two counters, both over 15 minutes and both counting only failed attempts:
- per IP address and email: 10 failures, so one account can't be guessed at.
- per IP address alone: 100 failures, so one machine can't try a common password on many accounts.

Successful logins don't count, so a real user who types their password right is never slowed down. IPv6 addresses are grouped by network (/56), because one person usually has a whole block of addresses. A blocked request gets `429 Too Many Requests` and the standard `RateLimit` headers. Behind Render's proxy, `TRUST_PROXY=1` makes Express read the visitor's real address from `X-Forwarded-For`.

**Trade-off:** someone could lock a real user out for 15 minutes by failing on purpose, but only from their own IP address, because the main counter is keyed on IP and email together.

**Alternatives:**
- **Writing it myself**: a `Map` of counters is 20 lines, but the library already handles windows, headers, IPv6 grouping and pluggable stores.
- **Storing counters in Redis or Postgres** (`rate-limit-redis`): needed with several server instances, which all have to share one count. Kotona runs one instance, so memory is fine for now, and the store can be swapped without changing the routes.
- **Rate limiting at the proxy or CDN** (Nginx, Cloudflare): good extra protection, but it lives outside the code and the tests.
- **Locking the account after N failures**: also stops guessing, but lets anyone lock out any user from anywhere.
- **CAPTCHA after a few failures**: adds friction and a third-party service; could be added later.

## Chores that rotate

No new libraries: chores are plain Prisma models and Express routes. The design choices are in the data model and the rules.

**The model.** A `Chore` repeats every N days and has a due date and an assignee (whose turn it is). `ChoreParticipant` holds the people it rotates between, in order, so a chore can rotate between just some of the flatmates. `ChoreCompletion` is the history: who did it and when.
- A participant row has a composite foreign key to `Membership` (household and user). The database itself guarantees that only members of that household can be in a rotation, and leaving the household removes you from every rotation (`onDelete: Cascade`).
- A second composite key ties each participant row to its chore's household, so the two can't disagree.

**Rules:**
- **Whose turn is next:** the person after the assignee in the rotation, wrapping round. If someone else covers for them, the turn still moves on from the assignee, so covering for a flatmate doesn't cost you your own turn.
- **When it's due again:** counted from the day it was actually done, not from the old due date. A chore done three days late isn't due again at once. The alternative, a fixed schedule ("bins every Tuesday"), suits collection days better and could be added later as an option.
- **Someone leaves, or is taken out of a rotation:** if it was their turn, it goes to the next person after them in the old order who is still in. This happens in the same locked transaction as the membership change.
- These rules are pure functions in `apps/api/src/chores.ts`, unit tested without a database.

**Dates without time zones.** Due dates are Postgres `DATE` columns ("2026-12-23"), not timestamps, because a chore is due on a day, not at an instant. The server doesn't know each person's time zone, so "Done" sends the user's local date. The API accepts it only if it is within one day of the UTC date: time zones run from UTC-12 to UTC+14, so that covers every real "today". Days are added at UTC midnight, so daylight-saving changes can't shift a date. *Alternative:* store a time zone per household and let the server work out "today". This is more correct, but it's another setting to get wrong.

**Two people pressing Done at once.** Each chore has a `turn` counter that goes up on every completion. "Done" sends the turn number the person saw, and if it no longer matches the API answers `409 Someone has already marked this done`. Two kinds of conflict are handled:
- **A stale screen** (pressing Done on an old view): caught by the turn number. This is *optimistic concurrency*, the same idea as an ETag or a version column.
- **Two requests arriving at the same moment:** the route locks the chore row (`SELECT … FOR UPDATE`) before checking the turn. A test sends three Dones at once and expects exactly one 200. With the lock removed, all three succeeded.

*Alternatives:*
- Last write wins: double completions and a skipped person.
- A conditional `UPDATE … WHERE turn = $1` without a lock: atomic for the counter, but the edit route also changes the assignee, so both routes take the same lock.

**Not optimistic on screen.** A ticked shopping item changes on screen before the server answers. "Done" waits for the answer, because the server decides who's next and the new due date, and the browser would have to copy those rules to guess them. The answer takes a few milliseconds.

**One sync hook for every live tab.** The steps "join the room, then load, again on every reconnect" moved from the shopping page into `useLiveHousehold` (`apps/web/src/live.ts`). Shopping and chores both use it, and each page listens only for its own events (`item:*`, `chore:*`).

## Shared costs and settling up

No new libraries. The interesting parts are how money is stored, the settle-up algorithm and the rules that stop money from going missing.

**Money is whole cents.** Amounts are `Int` cents in the database and in JSON, never floating point: `19.99 * 100` is `1998.9999999999998` in JavaScript.
- The form reads what people type ("12,50", "1 200 €") with `parseAmount` in `@kotona/shared`, using text and integer maths only.
- An expense is split with `splitEvenly`. €10 between three people is 334 + 333 + 333 cents, so the shares always add up to the total, and the odd cents go to the first people in household order.
- *Alternatives:* Postgres `NUMERIC` with a decimal library (decimal.js, dinero.js). That's needed for currency conversion or interest; overkill for splitting a grocery bill.

**The model.**
- `Expense` (who paid, how much), with one `ExpenseShare` row per person. Storing shares, not just "split between these people", means uneven splits can come later without changing the table.
- `Payment` (money handed from one member to another).
- Database `CHECK` constraints in the migration reject amounts of zero or less and payments to yourself, whatever the code does.

**Balances** = paid − shares + payments sent − payments received, summed by the database with `GROUP BY` rather than by loading every row. Across a household they always add up to zero.

**The fewest payments to settle up.** With *k* people who aren't even, *k* − 1 payments always work. You can do better only when a smaller group's balances cancel out on their own: a group of *m* people needs *m* − 1 payments. So the minimum is *k* minus the largest number of zero-sum groups the people can be split into.
- **Exact search:** finding those groups is NP-hard in general (it contains the subset-sum problem). Households are small, so `src/settle.ts` tries every subset with bitmask dynamic programming, O(2ᵏ·k). That takes about a million steps for 16 people. Within each group, the person who owes most pays the person owed most.
- **Greedy fallback:** above 16 unsettled people it uses the greedy plan alone, which needs at most *k* − 1 payments.
- **Why it matters:** balances of +2, +2, +3, −3, −4 take 4 payments the greedy way but 3 with the exact search, and that example is the test.
- **Proof:** a property test checks 300 random households against a separate, very slow brute-force search.
- *Alternatives:* greedy only (what many apps do: simple, but sometimes one payment more than needed), or a min-cost-flow solver (it minimises money moved, not the number of payments).

**Money can't disappear when people leave.**
- **Leaving:** you can't leave, or be removed, while you owe money or are owed it. The API answers `409 Settle up first: You owe €4.00.`
- **History:** an expense or payment that involves a former member can't be deleted, because that would give someone who is gone a balance again.
- **Accounts:** users are referenced with `onDelete: Restrict`, so money history never loses who paid.
- **Concurrency:** every money change takes the same household row lock as member changes. Without it, "Bob leaves" and "add an expense Bob shares" could both succeed at the same moment, and Bob would be gone owing €5. A test runs the two at once. With the lock removed (and a short pause to widen the gap) it failed 3 times out of 3.

**One "costs changed" event, then a reload.** Shopping items and chores send the changed row, and the page merges it in. A new expense changes everyone's balance and the settle-up plan, so the page reloads the whole costs summary (one request) whenever `costs:changed` arrives. Reloads can overlap, so the page only uses the answer to its most recent request. *Alternative:* send the new balances in the event. That's less traffic, but it duplicates the summary endpoint and would have to be checked per member.

**Currency.** One currency, EUR, for now (`CURRENCY` in `@kotona/shared`). A currency per household would be a single column. Mixing currencies in one household would need exchange rates, which is a much bigger feature.

**A bug found on the way: connecting twice.** The "Reconnecting…" flash seen in milestone 4 came back while testing at phone width, so I chased it down:
- In development, React runs effects twice. The page then called `socket.connect()` while the first connection was half open.
- Socket.IO then sent a second handshake for the same connection, the server closed it, and the client waited a second before reconnecting.
- Logs showed `connect` twice, then `transport close`. `useLiveHousehold` now calls `connect()` only when the socket isn't already connecting (`socket.active`). Five reloads were clean afterwards, where every reload had flashed before.

## Input checking: Zod

**Why:** every request body is checked against a schema before it's used. The same schema produces the TypeScript type, so the front end and the API agree on the shape of the data.

**Alternatives:** Joi or Yup (older, weaker TypeScript support), Valibot (smaller, newer).

## Tests: Vitest and Playwright

**Why:** Vitest runs unit and API tests and is quick. Playwright drives a real browser for end-to-end tests ("sign up, create a household, add an item"). Both are current standards.

**Alternatives:** Jest (older, slower with TypeScript), Cypress (end-to-end, browser-only and slower in CI).

## Package manager: npm workspaces

**Why:** one install for the whole monorepo, and the front end and the API share a `@kotona/shared` package (the Zod schemas and types). npm comes with Node, so there's nothing else to install. The original plan was pnpm, but Node 25 and later no longer include corepack, the tool that switched pnpm on, and npm workspaces do the same job here.

**Alternatives:** pnpm (faster, stricter about dependencies, needs a separate install), Yarn, Bun, or Turborepo or Nx on top (they cache builds across packages: useful for big repos, overkill here).

## Running and shipping: Docker, GitHub Actions, Render

**Why:** Docker runs Postgres locally with one command and packages the app the same way it runs in production. GitHub Actions runs the type checks and tests on every push, and employers look for that green tick. Render has a free tier for a Node service and a Postgres database.

**Alternatives for hosting:** Fly.io (similar, closer to the metal), Railway (simple, paid), Vercel (great for front ends, awkward for a long-running WebSocket server), or a cheap VPS such as Hetzner (cheapest, more admin).

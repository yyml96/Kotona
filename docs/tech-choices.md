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

## Login: sessions in a secure cookie

**Why:** passwords are hashed with Argon2, the current recommended hashing algorithm. After login the server stores a session and gives the browser an `httpOnly` cookie that JavaScript can't read, which protects against token theft through XSS (attacks that inject scripts into the page). Logging out removes the session on the server, so it ends at once.

**Alternatives:**
- **JWT (JSON Web Tokens)**: popular, and no session lookup needed. But a JWT can't be cancelled before it expires, and storing it in `localStorage` exposes it to XSS. Often used where sessions would be simpler.
- **Auth services (Auth0, Clerk, Supabase Auth)**: quicker and safer for a real business, but they hide what an interviewer wants to hear me explain.
- **"Sign in with Google" (OAuth)**: could be added later on top of sessions.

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

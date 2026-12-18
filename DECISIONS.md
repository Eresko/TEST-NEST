# Decisions

Why this project is built the way it is, in the owner's own words. Each
`<!-- OWNER: ... -->` block is for you to replace with your answer.


## Money type

Chosen: `amount` is `Float` / `DOUBLE PRECISION`.

We store it in the database as DOUBLE PRECISION (Float in Prisma) and return it 
in GraphQL as a Float, rounding it using `Math.round((x + Number.EPSILON) * 100) / 100`.

Without rounding, sums derived from seeds in JS/Float would end up with trailing digits like 0.30000000000000004.

An alternative would be using `NUMERIC(18, 2)` / `Decimal` in the database. 
However, given the current schema—which uses two decimal places—relying on `float` 
combined with rounding is simpler and avoids the need to convert to `Decimal` across all DTOs. 
If exchange rates or fractional cents were to be introduced, I would switch to `NUMERIC` / `Decimal`.


## Primary keys and seed data

Chosen: `SERIAL` ids.

In the seed migration `20261201132417_data`, explicit IDs have been inserted 
(up to 10 for `users`, up to 1001 for `accounts`, and up to 70 for `transactions`), 
which has resulted in the DB `SERIAL` counters remaining at 1.
If you tried to insert it via Prisma without a fix, it would crash immediately.
Fixed by adding a new migration with `setval(pg_get_serial_sequence(...), MAX(id))`.


## Balance and available

Chosen: Derived dynamically from transactions (`COMPLETED` for `balance`; `COMPLETED` minus unresolved outgoing `HELD` for `available`).

Only COMPLETED transactions are factored into the balance (+ for incoming, - for outgoing);
FAILED transactions and HELD transactions do not affect the balance.
The `available` balance is calculated by subtracting only those outgoing `HELD`
transactions that do not have a child transaction (linked via `parent_id`) 
with a status of `COMPLETED` or `FAILED`.


## Monthly stats

Chosen: Grouped by `(month, currency)` in UTC, excluding internal transfers and net of refunds.

Months are determined strictly in UTC (createdAt.toISOString().slice(0, 7)),
so tx 11 (2026-01-31 23:30:00-05) falls into 2026-02.
Transfers between a single user’s own accounts (for example, tx 6 between 101 and 102, tx 31 between 102 and 101)
are considered neither income nor an expense.
Refunds (inbound transactions with a `parent_id`, such as tx 9, 13, and 52)
decrease expenses, while subsequent charges (tx 53) increase expenses.
Счета в разных валютах (USD, EUR, GBP) не складываются в одну сумму без курса обмена,
поэтому статистика отдается в разрезе (month, currency)


## Mutations and concurrency

Chosen: Database transactions (`prisma.$transaction`) with row-level `SELECT ... FOR UPDATE` locks ordered by `account.id`.

When running 2 replicas (app-1, app-2) behind Nginx—using round-robin rather
than sticky sessions—in-memory process locks do not prevent race conditions.
Therefore, every mutation (deposit, withdraw, transfer) is performed within
a `prisma.$transaction`, using `SELECT ... FOR UPDATE` to lock account rows—ordered
by `account.id` (to prevent deadlocks during reciprocal transfers, such as A → B and B → A)—after 
which the `available` balance is recalculated and a transaction record is created.



## Nested data in GraphQL

Chosen: Eager loading of the user aggregate in a single `prisma.user.findFirst` query with in-memory TypeScript aggregation.

The entire user aggregate (user -> accounts -> incoming/outgoing + children) is loaded 
in a single `prisma.user.findFirst` query using `include`, while `balance`, `available`,
and `monthlyStats` are calculated in-memory using TypeScript.
For a request without transactions, the same single query with an `include`
clause is executed (bypassing `DataLoader` and `@ResolveField`); since a user has only a few accounts,
a single query is simpler and faster than a series of round-trip requests to the database.



## Database initialization

Chosen: Running `npx prisma migrate deploy` on container startup before starting the Node process.

Migrations are triggered by the command `npx prisma migrate deploy && node dist/main`
when the `app` container starts.
When two replicas start simultaneously, the DB advisory lock mechanism
(pg_advisory_lock) built into Prisma forces the second replica to wait until the first has
applied the migrations; once that is done, the second replica detects that there are no pending
migrations, and both proceed to launch the server.
An alternative would be a separate `migrate` init container in `docker-compose.yml`,
but due to the `--abort-on-container-exit` flag in the `Makefile`,
it would cause the entire service to stop.



## Dockerfile

Chosen: Single-stage `node:alpine` image with cached dependency layers and pre-compiled `dist/`.

A single-stage image based on `node:alpine` is used, with `openssl`
(required by the Prisma engine on Alpine) and `make` installed. 
Dependency layers (`package*.json`, `prisma/`) are cached before the source code is copied,
and the code is pre-compiled into `dist/`.


## Template conventions

Chosen: Monolithic NestJS setup on port 3917 with committed Prisma client and DB-level locking, overriding default skill presets.

I kept the default port 3917, placed all tests strictly within the `tests/` 
directory, and included the generated client—located at `src/generated/prisma` 
in the repository.
I removed the microservices architecture mentioned in `architecture/SKILL.md` 
(it was excessive overengineering for a monolith with only three tables), 
deleted `numberScalarMode: 'integer'` from `nestjs-graphql/SKILL.md` 
(as it would have broken fractional amounts in GraphQL),
and replaced the in-memory locking/caching mechanism described in `wallet/SKILL.md`
with database transactions using `FOR UPDATE` (since local memory is not shared across two replicas).



## What I delegated

Chosen: Architectural solutions, rules for handling edge cases, and the design of parallel execution mechanisms; generation of boilerplate code, and SQL migrations for bug fixes


Developing a locking strategy that uses `SELECT ... FOR UPDATE` and orders account IDs to prevent deadlocks when working with two replicas, while accounting for month boundaries in UTC, excluding internal transfers, and handling the offsetting of refunds;


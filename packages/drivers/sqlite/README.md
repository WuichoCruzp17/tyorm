# `@tyorm-project/sqlite`

The SQLite adapter uses Node.js's built-in `node:sqlite` module and does not require a separate native driver dependency.

## Requirements and setup

The package requires Node.js `^22.16.0 || >=24.0.0`. Install `@tyorm-project/core` and `@tyorm-project/sqlite`, then register the provider:

```ts
import { DataSource } from "@tyorm-project/core";

const db = await DataSource.connect({
  type: "sqlite",
  database: process.env.SQLITE_DATABASE ?? "./app.sqlite",
  providers: {
    sqlite: async () => (await import("@tyorm-project/sqlite")).sqliteProvider(),
  },
  entities: [User],
});
```

Replace `User` with your registered entity classes. Use `":memory:"` for an in-memory database or a filesystem path for a persistent database. Close the DataSource to release the database handle.

## Connection management

SQLite does not use a connection pool in this driver. Each `SQLiteDriver`
opens one `node:sqlite` database handle per `DataSource`; operations take an
exclusive lease that is serialized with other operations on that DataSource.
Thus, one DataSource runs at most one leased operation at a time, and
transactions keep the lease until commit, rollback, or release. Core's
`pool.min`, `pool.max`, `pool.acquireTimeoutMs`, and `pool.idleTimeoutMs`
settings do not apply.

Closing the DataSource waits for the current lease to finish and then closes
the database handle. The one-handle limit is per DataSource, not global:
separate DataSources open separate handles, including when they use the same
database file.

## SQLite behavior

- The driver owns one synchronous SQLite connection per DataSource and serializes connection leases. In-memory databases are shared by all operations through that DataSource.
- Transactions support SQLite's default isolation or `SERIALIZABLE`. `readOnly: true` and other isolation levels are rejected.
- SELECT, relationship joins, grouping, aggregates, pagination, and mutations are compiled by the adapter. Vector-distance expressions are not supported.
- Keep database files and connection handles within trusted application code; use repositories and `DataSource` for ordinary operations.

See the [root README](../../../README.md) for shared API examples and the [Core guide](../../core/examples/guide/README.md) for query and transaction examples.

## Development and tests

From the monorepo root:

```powershell
pnpm --filter @tyorm-project/sqlite typecheck
pnpm --filter @tyorm-project/sqlite test
pnpm --filter @tyorm-project/sqlite build
```

The package tests use in-memory SQLite and do not require a separate database server. Its package entry exports the provider, driver, and SELECT compiler; connection and compiler-helper implementations are internal package details.

The public exports are `sqliteProvider`, `SQLiteDriver`, and `SQLiteSelectCompiler`. Applications normally need only the provider.

## Batch upserts

`Repository.saveMany(rows)` executes one parameterized INSERT with an
ON CONFLICT clause for the full assigned primary key and returns the number
of affected rows. Supply the same insert and update columns in every row
and include each primary key once per call. The driver caps each statement
at 32,766 parameters. Use a transaction to group multiple calls when they
must commit together.

# `@tyorm-project/sqlserver`

The SQL Server adapter provides the SQL Server driver and T-SQL compiler for
TyORM. It currently requires Node.js 22 or later. Applications register it
explicitly with Core's `DataSource`.

## Application setup

Install `@tyorm-project/core` and `@tyorm-project/sqlserver`, then configure a provider:

```ts
import { DataSource } from "@tyorm-project/core";

const db = await DataSource.connect({
  type: "sqlserver",
  host: process.env.SQLSERVER_HOST,
  port: process.env.SQLSERVER_PORT === undefined ? undefined : Number(process.env.SQLSERVER_PORT),
  database: process.env.SQLSERVER_DATABASE!,
  username: process.env.SQLSERVER_USER,
  password: process.env.SQLSERVER_PASSWORD,
  providers: {
    sqlserver: async () => (await import("@tyorm-project/sqlserver")).sqlServerProvider(),
  },
  entities: [User],
});
```

Replace `User` with registered entity classes. Close the `DataSource` during
application shutdown. The initial implementation supports SQL Login
credentials only; integrated and managed-identity authentication are not
implemented. Use a least-privilege account.

## Supported behavior in the initial implementation

- `DataSource` provider and pooled SQL Login connections.
- TLS encryption and server-certificate validation are enabled by default.
  `driverOptions.trustServerCertificate` and `driverOptions.encrypt` can
  override those settings; do not disable verification for remote servers.
- SELECT compilation supports the Core expression, predicate, relation join,
  grouping, aggregate, and pagination nodes except vector distance. Pagination
  without an explicit order uses `ORDER BY (SELECT NULL)` and is not stable
  across executions.
- Real-engine SELECT tests cover owning and inverse `OneToOne` and
  `ManyToMany` joins, composite-key joins with matching rows, and `OneToMany`
  joins. SQL Server returns `bigint` values as strings (including values above
  JavaScript's safe-integer range), compiler-projected `decimal` values as
  exact strings, `date`/`datetime` values as `Date`, `bit` values as booleans,
  UUIDs as strings, and SQL `NULL` as `null`. Decimal columns and decimal
  aggregates are converted to `varchar(41)` in generated SELECTs; mutation
  `OUTPUT` values use the same exact string representation.
- `DataSource.executeProcedure` supports IN, typed OUT, and typed INOUT
  parameters. OUT/INOUT descriptors use Core column types; `rows` contains the
  first result set, `resultSets` contains all result sets, and
  `outputParameters` contains values in argument order (with `undefined` at IN
  positions). Decimal OUT/INOUT values use a 41-character Unicode string
  binding so values retain their full precision. Calls inside
  `DataSource.transaction` use its transaction-bound connection. SQL Server
  integration tests validate these results and transaction semantics using a
  temporary procedure and table in `tempdb`; this avoids persistent DDL.
  Scalar function execution is supported; table-valued functions are not
  currently mapped.
- INSERT, UPDATE, DELETE, and `Repository.save` compile to SQL Server
  statements. Real-engine integration tests cover generated identities,
  composite-key saves, updates, deletes, rollback, a rejected CHECK-constraint
  violation followed by a successful operation, and concurrent same-key saves
  using unique global temporary tables. Returned values use the SQL Server
  `OUTPUT` clause without `INTO`. SQL Server rejects these mutations with
  error 334 when the target table has enabled triggers; INSERT, UPDATE, DELETE,
  and `Repository.save` are therefore unsupported on those tables. The
  integration test verifies the rejection and that existing data remains
  unchanged. No trigger-compatible fallback is implemented. Assigned-key
  saves use `MERGE` with `HOLDLOCK`;
  the integration suite also exercises simultaneous same-key saves through
  two independent `DataSource` pools against a uniquely named persistent test
  table, which is removed after the test. A persistent-table case also checks
  an ORM metadata default, a nullable value, and exact `decimal(18, 4)` and
  `decimal(38, 18)` round trips through `save` and `findById`. Direct raw SQL
  through an acquired connection still uses the `mssql` driver's JavaScript
  number mapping for decimals; use SQL `CONVERT(varchar(...), value)` when
  reading high-precision decimals through that advanced API.
- SQL Server read-only transactions are rejected explicitly.

## Connection pool

`SqlServerDriver.connect()` creates one `mssql` `ConnectionPool` that is shared
for the lifetime of the driver. The pool defaults to `min: 0` and `max: 10`.
Configure its supported limits through `DataSource`:

```ts
pool: {
  min: 0,
  max: 10,
  acquireTimeoutMs: 30_000,
  idleTimeoutMs: 30_000,
}
```

`idleTimeoutMs` is optional. Each `DataSource` operation gets a logical
connection wrapper; SQL requests use the shared pool, and `release()` ends the
wrapper rather than closing the pool. A transaction uses one pooled connection
until commit or rollback; releasing a wrapper with an active transaction rolls
it back. `DataSource.close()` closes the shared pool and prevents further use.

`pool.acquireTimeoutMs` is mapped to `mssql`'s
`pool.acquireTimeoutMillis`. Its default remains the `mssql` default of
30,000 ms when omitted. `pool.idleTimeoutMs` maps to
`pool.idleTimeoutMillis` and also defaults to `mssql`'s 30,000 ms when omitted.
`pool.max` limits connections per `DataSource`, not globally across multiple
DataSources or application processes. Real-engine tests verify acquisition
timeout and pool recovery, retirement after the configured idle period, and
pool closure while a read is running.

Connection establishment and request execution use separate
`driverOptions.connectionTimeoutMs` and `driverOptions.requestTimeoutMs`
settings. Both default to 15,000 ms and must be positive safe integers.
`connectionTimeoutMs` maps to `mssql`'s connection timeout; `requestTimeoutMs`
maps to its per-request execution timeout. A timed-out request is cancelled;
the integration suite verifies that a subsequent request can use the pool.
`mssql` pool closure waits for active requests and transactions and has no
timeout, so finish or roll back transactions before closing the `DataSource`.

The SQL Server adapter is available as an initial version. Phase 8.10 is
closed with trigger-safe mutations tracked as technical debt; consult the root
[`AGENTS.md`](../../../AGENTS.md) for the validation record and follow-up
scope.
The package root exports `sqlServerProvider`, `SqlServerDriver`, and
`SqlServerSelectCompiler`; use the provider for normal application setup.
Direct driver construction and acquired `DatabaseConnection` objects are
advanced, privileged capabilities that can execute raw SQL. Keep them within
trusted code. `SqlServerConnection` is internal and is not exported from the
package root.

## Development

From the monorepo root:

```powershell
pnpm --filter @tyorm-project/sqlserver typecheck
pnpm --filter @tyorm-project/sqlserver test
pnpm --filter @tyorm-project/sqlserver build
```

Database integrations are excluded by default. Enable them only after
independently confirming a disposable database and a non-administrative
least-privilege account. The guard requires
`SQLSERVER_TEST_DATABASE=tyorm_test`,
`TYORM_RUN_DB_INTEGRATION=1`, and
`TYORM_TEST_DATABASE_ISOLATED=1`. Configure credentials in an ignored
`.env.test` file; the confirmation flag does not independently verify
isolation. For persistent-table DDL tests, an administrator can use
[`scripts/grant-test-user-permissions.sql`](./scripts/grant-test-user-permissions.sql)
after replacing the database-user placeholder. It creates a dedicated schema
and grants `CREATE TABLE` at database scope while limiting `ALTER` and data
access to that schema; that schema-level `ALTER` permits table and trigger DDL
there. The script does not revoke existing permissions. Verify effective
grants before enabling integrations; use
[`scripts/inspect-sqlserver-test-permissions.sql`](./scripts/inspect-sqlserver-test-permissions.sql)
while connected as the test account to inspect its current roles and
permissions without changing the database. The read-only integration smoke
test uses the driver's default TLS
certificate validation. Configure SQL Server with a certificate trusted by
Node.js whose identity matches the configured host; the test does not bypass
certificate verification for self-signed certificates. If the CA is installed
in the Windows system certificate store rather than Node's bundled roots, run
the test with `$env:NODE_OPTIONS='--use-system-ca'` in PowerShell and set the
host to a name present in the certificate. The integration suite checks a
parameterized driver read, `DataSource` SELECTs and relation joins over SQL
Server catalogs, temporary stored-procedure IN/OUT/INOUT and result handling,
transaction commit/rollback and procedure errors, pool acquisition and request
timeouts with recovery, idle-connection retirement, and pool closure while a
read is running. A local TCP listener also verifies connection-timeout
behavior without sending requests to an external host. The suite performs
mutations over uniquely named global temporary tables in `tempdb`; those
temporary objects are removed when the owning pool closes. A separate DDL
integration test first verifies scoped permissions, then creates uniquely
named tables and a trigger in the dedicated `tyorm_tests` schema. It verifies
SQL Server error 334 for mutations
using `OUTPUT` against a table with triggers, drops the objects in `finally`,
and checks that cleanup removed them. Run it only against the disposable
`tyorm_test` database with the documented schema grants. The persistent
concurrency integration likewise uses a unique table in `tyorm_tests` and
verifies its removal; neither test requires manually coordinated query windows.

## Batch upserts

`Repository.saveMany(rows)` executes a parameterized MERGE with HOLDLOCK and
matches by the full assigned primary key. Supply the same insert and update
columns in every row and include each primary key once per call. The driver
returns the MERGE row count and limits each batch to 2,098 application
parameters, reserving two parameters for the driver's sp_executesql call.
Use a transaction if several calls must commit together.

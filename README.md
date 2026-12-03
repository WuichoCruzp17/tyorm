# TyORM

TyORM is a TypeScript ORM inspired by Java Persistence API (JPA). It combines decorator-based entity metadata with an explicit query API for building parameterized SQL. Use `DataSource` with a database provider to query registered entities and write through repositories. The SQL Server adapter is available with documented limitations, including mutations on tables with enabled triggers. Database-independent query semantics, relationship resolution, projections, and transaction orchestration live in Core.

## Supported databases

| Database   | TyORM driver                                           | Connector used by the driver                                                                      |
| ---------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| PostgreSQL | [`@tyorm-project/postgres`](packages/drivers/postgres) `0.1.0` | `pg` `^8.16.3` in the package manifest, with `8.23.1` resolved by the workspace lockfile.         |
| MySQL      | [`@tyorm-project/mysql`](packages/drivers/mysql) `0.1.0`       | `mysql2` `^3.0.0`, with `3.24.6` resolved by the workspace lockfile.                              |
| SQLite     | [`@tyorm-project/sqlite`](packages/drivers/sqlite) `0.1.0`     | Built-in `node:sqlite`. The package requires Node.js 22.16+ within the 22.x line, or Node.js 24+. |
| SQL Server | [`@tyorm-project/sqlserver`](packages/drivers/sqlserver) `0.1.0` | `mssql` `12.8.1`. The package requires Node.js 22 or later. Mutations on trigger-enabled tables are not supported. |

The TyORM version identifies the adapter package. For PostgreSQL, `pg` has its own version. For SQLite, the SQLite engine version comes from the Node.js runtime and can be checked with `SELECT sqlite_version()`. The workspace validation on Node.js 26.13.0 used SQLite 3.54.0.

PostgreSQL, MySQL, SQLite, and SQL Server support SELECT queries, repository reads and writes, and transactions through `DataSource`. SQL Server has a known limitation for tables with enabled triggers; see its [README](packages/drivers/sqlserver/README.md) for supported capabilities and limitations.

## Node.js compatibility

The workspace has passed `pnpm typecheck` and `pnpm test` on Node.js 22.16.0, 24.22.3, and 26.13.1. These runs used the default test configuration, which excludes database integration tests.

The `@tyorm-project/sqlite` package declares `^22.16.0 || >=24.0.0` in its `engines` field because it uses the built-in `node:sqlite` module. The `@tyorm-project/sqlserver` package requires Node.js `>=22`. The Core, PostgreSQL, and MySQL packages do not currently declare Node.js `engines` ranges; the versions above are the versions verified for the workspace.

## Packages and architecture

| Package                                        | Responsibilities                                                                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@tyorm-project/core`](packages/core)                 | Entity and relation decorators, metadata registry and validation, query AST and builders, semantic resolution, projection APIs, DataSource, repositories, transaction management, and driver contracts. |
| [`@tyorm-project/postgres`](packages/drivers/postgres) | The PostgreSQL provider, SELECT and mutation compilation, connection pooling through `pg`, and PostgreSQL transaction and error handling.                                                               |
| [`@tyorm-project/mysql`](packages/drivers/mysql)       | The MySQL provider, SELECT and mutation compilation, connection pooling through `mysql2`, and MySQL transaction handling.                                                                               |
| [`@tyorm-project/sqlite`](packages/drivers/sqlite)     | The SQLite provider, SELECT and mutation compilation, and transaction management over a single `node:sqlite` connection.                                                                                |
| [`@tyorm-project/sqlserver`](packages/drivers/sqlserver) | SQL Server provider and T-SQL SELECT/mutation compiler, with real-engine validation and documented trigger limitations. |

## Connection capacity and pooling

Each `DataSource` owns its own pool or database connection. The limits below
apply per `DataSource`, not globally to the application, process, or database
server. Creating multiple DataSources or application processes can therefore
increase the total number of open database connections.

| Driver | Default capacity per `DataSource` | Pool behavior and supported settings |
| ------ | --------------------------------- | ------------------------------------ |
| [PostgreSQL](packages/drivers/postgres/README.md) | Up to 10 pooled connections (`min: 0`) | `pool.max`, `min`, `acquireTimeoutMs`, and `idleTimeoutMs` are applied. A checked-out connection is returned after an operation; transactions hold it until completion. |
| [MySQL](packages/drivers/mysql/README.md) | Up to 10 pooled connections | `pool.max` and `idleTimeoutMs` are applied (60-second idle timeout by default). `min` and `acquireTimeoutMs` are not currently applied. Transactions hold a checked-out connection until completion. |
| [SQLite](packages/drivers/sqlite/README.md) | 1 connection | No pool is used. Operations acquire an exclusive lease and are serialized; `pool.*` settings do not apply. |
| [SQL Server](packages/drivers/sqlserver/README.md) | Up to 10 pooled connections (`min: 0`) | `pool.max`, `min`, `acquireTimeoutMs`, and `idleTimeoutMs` are applied. Transactions use one pooled connection until completion. |

At a pooled driver's connection limit, additional requests wait according to
that driver's pool behavior. See each driver README for lifecycle details and
configuration examples. `idleTimeoutMs` controls how long an unused pooled
connection may remain before the underlying driver retires it; it does not
time out an active query or a connection held by a transaction. SQLite has no
idle-pool timeout because it keeps one database handle open until the
`DataSource` closes.

## SQL Server limitations

The SQL Server adapter is available as an initial version. INSERT, UPDATE,
DELETE, and `Repository.save` use SQL Server's `OUTPUT` clause without `INTO`;
SQL Server rejects these mutations with error 334 when the target table has
enabled triggers. Trigger-enabled tables are therefore not supported for these
operations. This is documented technical debt, not a silently handled case.
High-precision decimal values read through an acquired raw `DatabaseConnection`
also require an explicit `CONVERT(varchar(...), value)` to avoid the `mssql`
driver's JavaScript-number mapping. See the [SQL Server driver README](packages/drivers/sqlserver/README.md).

## Package documentation

- [`@tyorm-project/core`: architecture, API boundaries, and encapsulation](packages/core/README.md)
- [`@tyorm-project/postgres`: PostgreSQL configuration and driver development](packages/drivers/postgres/README.md)
- [`@tyorm-project/mysql`: MySQL configuration and driver development](packages/drivers/mysql/README.md)
- [`@tyorm-project/sqlite`: SQLite configuration and driver development](packages/drivers/sqlite/README.md)
- [`@tyorm-project/sqlserver`: SQL Server configuration, capabilities, and limitations](packages/drivers/sqlserver/README.md)

### Choose and install one driver

Core does not bundle or depend on a database driver. In an application, install `@tyorm-project/core` and only the adapter for the database you use: `@tyorm-project/postgres`, `@tyorm-project/mysql`, `@tyorm-project/sqlite`, or `@tyorm-project/sqlserver`. The application supplies a `providers` map, and `DataSource.connect` invokes only the provider whose key matches `type`. Use a dynamic import in that provider factory to avoid importing unused adapters. TyORM does not auto-discover a driver from `type`; the matching provider must be registered.

For example, a PostgreSQL application registers only its provider:

```ts
const providers = {
    postgres: async () => (await import('@tyorm-project/postgres')).postgresProvider()
};
```

Pass this map with `type: 'postgres'` and the rest of your `DataSourceOptions` to `DataSource.connect`. The repository workspace contains all adapters for development, but a consuming application only needs to install Core and its selected adapter.

### Metadata and relationships

Decorators record declarations on an entity class. `getEntityMetadata` reads the table, column, and primary-key declarations. `OrmMetadataModel` combines the registered entities, resolves relation ownership and join columns, and validates the resulting model. You can construct the model from an array of entity metadata or from a `MetadataRegistry` using `OrmMetadataModel.fromRegistry`. `DataSource.getRepository(Entity)` uses this registered metadata for the entity's table, scalar columns, and keys; decorated custom repositories reuse the same mapping.

Supported relations are `ManyToOne`, `OneToMany`, `OneToOne`, and `ManyToMany`. `JoinColumn` supplies explicit physical foreign-key mappings. `JoinTable` describes the junction table and the two sets of columns for a many-to-many relation. Composite keys can contribute multiple column pairs to a join.

### Query pipeline

```mermaid
flowchart LR
    R["Repository read or Query API"] --> A["SelectQuery AST"]
    M["OrmMetadataModel"] --> R
    A --> B["Validate and normalize"]
    B --> C["Resolve entities, aliases, columns, and joins"]
    M --> C
    C --> D["ResolvedSelectQuery"]
    D --> E["Provider SQL compiler"]
    E --> F["SQL and bound parameters"]
    F --> G["DatabaseConnection.execute"]
    G --> H["Rows or projected results"]
```

Repository reads such as `findById`, `findAll`, `existsById`, and `count` translate entity metadata and options into the same SELECT pipeline. Entity hydration happens after rows return. `save` and `executeMutation` use a separate mutation path not shown here.

1. **Build.** A `SelectQuery` describes the source entity, selected expressions, joins, filters, grouping, ordering, and pagination. Builders such as `column`, `eq`, and `param` create expression and predicate nodes.
2. **Validate and normalize.** Core checks the AST shape, aliases, clause rules, and pagination values. It then creates a frozen snapshot.
3. **Resolve.** `QuerySemanticResolver` looks up entities and properties, matches them to physical columns, and produces a direct or junction join plan from relation metadata.
4. **Compile and execute.** The selected provider renders SQL from the resolved query, quotes identifiers, and binds values. PostgreSQL uses numbered placeholders such as `$1`; MySQL and SQLite use positional `?` placeholders. The connection executes the compiled SQL and returns the driver's rows.

The current SELECT pipeline supports aliases, `DISTINCT`, `WHERE`, direct and junction `INNER JOIN` and `LEFT JOIN`, `GROUP BY`, `HAVING`, `ORDER BY`, `LIMIT`, and `OFFSET`. Aggregate expressions include `COUNT(*)`, `COUNT(column)`, `SUM`, `AVG`, `MIN`, and `MAX`.

## Run the PostgreSQL guide

The monorepo uses pnpm. From the repository root, install dependencies and build the packages and examples:

```sh
pnpm install
pnpm build
pnpm exec tsc -p packages/core/examples/guide/tsconfig.json
pnpm exec tsc -p packages/core/examples/guide/tsconfig.legacy.json
```

Set `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, and `PGPASSWORD` for a PostgreSQL database where your user can create temporary tables. Run:

```sh
node packages/core/examples/guide/run.mjs
```

If you already have the driver's local test environment file, a Node.js version with `--env-file` can load it directly:

```sh
node --env-file=packages/drivers/postgres/.env.test packages/core/examples/guide/run.mjs
```

The guide creates and seeds temporary tables, prints compiled SQL and query results, and demonstrates commit and rollback. See the [guide files and chapter index](packages/core/examples/guide/README.md).

### Run the PostgreSQL driver examples

After building the packages, run these from the repository root with the same PostgreSQL environment variables:

```sh
node packages/drivers/postgres/examples/basic-connection.mjs
node packages/drivers/postgres/examples/vector-search.mjs
```

The basic example uses a managed transaction and parameterized SQL. The vector example requires pgvector enabled in the target database and uses `DataSource` to find the nearest neighbors. Both examples create temporary tables.

## Usage examples

The following snippets build on the same entity declarations and DataSource. They assume your PostgreSQL schema already contains `departments(department_id, name)` and `employees(employee_id, display_name, department_fk)`. The runnable guide creates its own sample schema using temporary tables.

### Define and register entities

Initialize `Symbol.metadata` before evaluating Stage 3 decorated classes. With TypeScript legacy decorators, compile with `experimentalDecorators: true` and continue declaring column types explicitly. See the [legacy example](packages/core/examples/guide/legacy.ts) and its [TypeScript configuration](packages/core/examples/guide/tsconfig.legacy.json).

```ts
import "@tyorm-project/core/register";

import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OrmMetadataModel,
  PrimaryKey,
  QuerySemanticResolver,
  getEntityMetadata,
} from "@tyorm-project/core";

@Entity({ name: "departments" })
class Department {
  @PrimaryKey({ type: "integer", name: "department_id" })
  id!: number;

  @Column({ type: "string" })
  name!: string;
}

@Entity({ name: "employees" })
class Employee {
  @PrimaryKey({ type: "integer", name: "employee_id" })
  id!: number;

  @Column({ type: "string", name: "display_name" })
  name!: string;

  @ManyToOne(() => Department)
  @JoinColumn({ name: "department_fk", referencedColumnName: "department_id" })
  department!: Department;
}

const resolver = new QuerySemanticResolver(
  new OrmMetadataModel([
    getEntityMetadata(Department),
    getEntityMetadata(Employee),
  ]),
);
```

### Connect and execute a SELECT

`column('e', 'name')` uses the TypeScript property name. The resolver looks up the physical column `display_name`. `DataSource` loads the provider registered for the configured engine, resolves the query, and executes it with bound parameters. It acquires and releases a connection for each standalone query.

```ts
import { DataSource, column, eq, param, type SelectQuery } from "@tyorm-project/core";

const password = process.env.PGPASSWORD;
const db = await DataSource.connect({
  type: "postgres",
  providers: {
    postgres: async () => (await import("@tyorm-project/postgres")).postgresProvider(),
  },
  entities: [Department, Employee],
  host: process.env.PGHOST ?? "localhost",
  port: Number(process.env.PGPORT ?? 5432),
  database: process.env.PGDATABASE ?? "tyorm_test",
  username: process.env.PGUSER ?? "postgres",
  ...(password === undefined ? {} : { password }),
});

const employeeId = column("e", "id");
const employeeName = column("e", "name");

const query: SelectQuery = {
  kind: "select",
  from: { entity: Employee, alias: "e" },
  selections: [
    { expression: employeeName, alias: "employeeName" },
    { expression: column("d", "name"), alias: "departmentName" },
  ],
  joins: [
    {
      kind: "join",
      type: "inner",
      sourceAlias: "e",
      relation: "department",
      alias: "d",
    },
  ],
  where: eq(column("d", "id"), param("departmentId")),
  orderBy: [{ expression: employeeId, direction: "asc" }],
  limit: 10,
  offset: 0,
  distinct: false,
};

const { rows } = await db.execute(query, { departmentId: 1 });
console.table(rows);
```

For the PostgreSQL provider, this query compiles to:

```sql
SELECT "e"."display_name" AS "employeeName", "d"."name" AS "departmentName"
FROM "employees" AS "e"
INNER JOIN "departments" AS "d"
    ON "e"."department_fk" = "d"."department_id"
WHERE "d"."department_id" = $1
ORDER BY "e"."employee_id" ASC
LIMIT $2 OFFSET $3
```

The bound parameter array is `[1, 10, 0]`: department ID, limit, and offset. Values are sent separately from the SQL text. MySQL and SQLite use `?` placeholders instead of PostgreSQL's numbered placeholders.

Keep `db` open for the remaining examples and call `await db.close()` in your application's cleanup path.

### Connect to MySQL

Set `type: 'mysql'` and register the provider with `mysql: async () => (await import('@tyorm-project/mysql')).mysqlProvider()`. Set `database` to your existing MySQL database and supply the usual host, port, username, password and entity settings. The default MySQL port is 3306. Use `DataSource.executeMutation` for INSERT, UPDATE and DELETE, or `Repository.save` to persist an entity. Use transactional tables such as InnoDB. MySQL reads the affected row by primary key on the same connection and transaction. A generated key must use `AUTO_INCREMENT`.

### Connect to SQLite

Configure `type: 'sqlite'` and register `sqliteProvider`. The `database` option accepts a file path for persistent storage or `:memory:` for a database that lasts until the data source closes. This example uses the `Department` entity defined above and assumes that the file already has a matching `departments` table.

```ts
const sqlite = await DataSource.connect({
  type: "sqlite",
  database: "./app.sqlite",
  entities: [Department],
  providers: {
    sqlite: async () => (await import("@tyorm-project/sqlite")).sqliteProvider(),
  },
});

try {
  const department = await sqlite.transaction((scope) =>
    scope.getRepository(Department).save({ id: 1, name: "Research" }),
  );
  console.log(department.name);
} finally {
  await sqlite.close();
}
```

SQLite serializes access to a single connection per data source. Transactions support the default SQLite isolation or `SERIALIZABLE`. A transaction configured with `readOnly: true` is rejected.

### Group and filter results

Use the existing base query and replace its selections and ordering. Here `WHERE` filters source rows by department, then `HAVING` filters the resulting groups by their employee count.

```ts
import { count, gte } from "@tyorm-project/core";

const departmentName = column("d", "name");
const departmentId = column("d", "id");
const total = count();
const groupedQuery: SelectQuery = {
  ...query,
  selections: [
    { expression: departmentName, alias: "departmentName" },
    { expression: total, alias: "employees" },
  ],
  groupBy: [departmentId, departmentName],
  having: gte(total, param("minimum")),
  orderBy: [{ expression: total, direction: "desc" }],
};

const { rows: departmentTotals } = await db.execute(groupedQuery, {
  departmentId: 1,
  minimum: 2,
});
```

For the PostgreSQL provider, the query compiles to:

```sql
SELECT "d"."name" AS "departmentName", COUNT(*) AS "employees"
FROM "employees" AS "e"
INNER JOIN "departments" AS "d"
    ON "e"."department_fk" = "d"."department_id"
WHERE "d"."department_id" = $1
GROUP BY "d"."department_id", "d"."name"
HAVING COUNT(*) >= $2
ORDER BY COUNT(*) DESC
```

The bound parameter array is `[1, 2]`: department ID and minimum employee count.

### Map rows to automatic projections, DTOs, or records

The three APIs take a query and a map of aliases to expressions. They use this map to build the SELECT list. Automatic projections infer the alias keys and expose the raw values as `unknown`. DTO projections call a mapper for each row. A record schema defines reusable field decoders and returns a frozen object per row. These APIs accept an executor for compiled SQL, such as a connection lease supplied by a connected driver.

```ts
import {
  defineRecord,
  executeDtoQuery,
  executeProjectionQuery,
  executeRecordQuery,
  type DatabaseConnection,
} from "@tyorm-project/core";
import { PostgresSelectCompiler } from "@tyorm-project/postgres";

const compiler = new PostgresSelectCompiler();

class EmployeeDto {
  constructor(readonly name: string) {}
}

function decodeName(value: unknown): string {
  if (typeof value !== "string") {
    throw new TypeError("Expected an employee name.");
  }
  return value;
}

const employeeRecord = defineRecord({ name: decodeName });

async function projectEmployees(connection: DatabaseConnection) {
  const select = { name: employeeName };
  const parameters = { departmentId: 1 };

  const automatic = await executeProjectionQuery(
    connection,
    resolver,
    compiler,
    query,
    select,
    parameters,
  );

  const dtos = await executeDtoQuery(
    connection,
    resolver,
    compiler,
    query,
    {
      select,
      map: (row) => new EmployeeDto(decodeName(row.name)),
    },
    parameters,
  );

  const records = await executeRecordQuery(
    connection,
    resolver,
    compiler,
    query,
    employeeRecord,
    select,
    parameters,
  );

  return { automatic, dtos, records };
}
```

### Read entities through repositories

Get a repository for any registered entity with `db.getRepository(Entity)`. Repository reads hydrate scalar columns into entity instances using the entity prototype. Constructors and relation loading are bypassed. `findById` returns `null` when the key is absent, `existsById` returns a boolean, and `count` returns a `bigint`. Pass a single primary key as a scalar or a composite key as an object containing every key property. When paginating with `findAll`, the repository adds any missing primary-key columns to the sort order as tie-breakers.

A decorated repository can add methods while inheriting the standard operations. Register its entity in `DataSource`. The second type parameter specifies the ID type.

```ts
import {
  ReadRepository,
  RepositoryDecorator as Repository,
  literal,
} from "@tyorm-project/core";

@Repository(Employee)
class EmployeeRepository extends ReadRepository<Employee, number> {
  findByName(name: string): Promise<Employee[]> {
    return this.findAll({ where: eq(this.column("name"), literal(name)) });
  }
}

const employees = db.getRepository(EmployeeRepository);
const matches = await employees.findByName("Ada");
const page = await employees.findAll({
  orderBy: { name: "asc" },
  limit: 10,
  offset: 0,
});
const employeeCount = await employees.count();
```

### Use repositories in a transaction

Get repositories from the callback scope so that they share the transaction's connection. PostgreSQL executes operations on that connection one at a time, in submission order. The manager waits for pending SQL operations, commits on success or rolls back on failure, and releases the connection afterward. Repositories obtained from the scope can execute queries only while the callback is active.

```ts
const department = await db.transaction(
  async (scope) => {
    const departments = scope.getRepository(Department);
    return departments.findById(1);
  },
  { isolationLevel: "READ_COMMITTED", readOnly: true },
);
```

For compiled queries or parameterized SQL, `TransactionManager.transaction` supplies the connection directly and `TransactionManager.withContext` supplies a managed executor that tracks pending SQL operations. If rollback or release also fails, `TransactionError` carries the original and cleanup errors.

### Save an entity or execute an explicit mutation

`save` returns a new entity instance with the persisted scalar fields, including values generated by the database. The input object is preserved. With database-generated keys, omitting the generated values inserts a row. Supplying a generated key requires the complete primary key and at least one updatable field, and fails if the row is absent. With application-assigned keys, provide every key component and the required insert fields. PostgreSQL uses an atomic upsert and applies the supplied updatable fields on conflict. When concurrent saves update the same field, the last effective update wins.

Use `executeMutation` when you want to choose `insert`, `update`, or `delete` explicitly. Mutations use entity property names and bound values. Updates and deletes require the complete primary key as an object, including for single-column keys. Explicit updates with no matching row return an empty `rows` array and an `affectedRows` count of zero in PostgreSQL.

```ts
const savedDepartment = await db.transaction(async (scope) => {
  const departments = scope.getRepository(Department);

  // Choose a key reserved for this example in your database.
  const saved = await departments.save({ id: 100, name: "Research" });

  const { rows: updated } = await scope.executeMutation({
    kind: "update",
    entity: Department,
    key: { id: saved.id },
    values: { name: "Research and Development" },
  });
  console.table(updated);
  return departments.findById(saved.id);
});
```

### Search by vector distance in PostgreSQL

Enable the [pgvector extension](https://github.com/pgvector/pgvector) in the database and declare the physical column as `vector(n)`, where `n` is the embedding dimension. Register the entity with the PostgreSQL DataSource. For example, map `Document.embedding` with `@Column({ type: 'vector' })` and use `vectorDistance` to select and order by distance:

```ts
import { vectorDistance } from "@tyorm-project/core";

async function findNearest(
  source: DataSource,
  document: import("@tyorm-project/core").EntityTarget,
  embedding: readonly number[],
) {
  const distance = vectorDistance(
    column("d", "embedding"),
    embedding,
    "cosine",
  );
  return source.execute({
    kind: "select",
    from: { entity: document, alias: "d" },
    selections: [
      { expression: column("d", "id") },
      { expression: distance, alias: "distance" },
    ],
    joins: [],
    orderBy: [{ expression: distance, direction: "asc" }],
    distinct: false,
    limit: 5,
  });
}
```

`vectorDistance` supports Euclidean distance (`'l2'`, the default) and cosine distance (`'cosine'`). The driver binds the query vector as a parameter. The embedding length must match the column dimension. The SQLite provider rejects vector distance expressions.

### Call a PostgreSQL function

Use `executeFunction` to call an existing PostgreSQL function and receive its rows. Pass the schema and function name separately, and supply positional arguments as values.

```ts
const { rows: sales } = await db.executeFunction({
  schema: "reporting",
  name: "sales_by_customer",
  args: [1],
});
```

Inside `db.transaction`, use `scope.executeFunction` to share the transaction's connection with repository operations. PostgreSQL resolves overloaded function signatures from the supplied arguments.

### Call a PostgreSQL procedure with output parameters

Use `executeProcedure` to call an existing procedure. Pass input values in order. OUT and INOUT arguments declare their logical type with `type`; PostgreSQL returns OUT values in the result row, while drivers that support bound outputs expose `outputParameters` in argument order. For a signature such as `reporting.refresh_customer(IN customer_id integer, OUT updated_count integer)`, PostgreSQL returns one row with the output column `updated_count`.

```ts
const { rows: output } = await db.executeProcedure({
  schema: "reporting",
  name: "refresh_customer",
  args: [1, { mode: "out", type: { type: "integer" } }],
});
```

Use `scope.executeProcedure` inside `db.transaction` to share its connection. A procedure that issues its own COMMIT or ROLLBACK must be called outside that transaction scope. See the [PostgreSQL CALL reference](https://www.postgresql.org/docs/17/sql-call.html).

## Driver extension points

- `DriverProvider` creates a compatible driver and compiler for the engine selected by DataSource.
- `DatabaseDriver` manages the pool lifecycle and acquires connection leases.
- `DatabaseConnection` executes parameterized SQL and exposes transaction and release operations.
- `SqlCompiler` translates a resolved SELECT into a `CompiledQuery` with SQL and ordered parameters. Providers that support writes also implement `compileMutation`.
- `SqlDialect` defines identifier quoting and parameter placeholders.

A second database backend can implement these contracts while reusing the metadata model, query builders, semantic resolver, projections, and transaction manager. See the [Core contracts](packages/core/src/drivers/contracts), [compiler contracts](packages/core/src/query/compiler), and the [PostgreSQL](packages/drivers/postgres/src) and [SQLite](packages/drivers/sqlite/src) implementations.

These are advanced, low-level capabilities. A `DatabaseConnection` can execute caller-supplied SQL, and `TransactionManager.transaction` exposes that connection to its callback; these APIs do not apply the entity and query validation performed by `DataSource`. Keep such handles within trusted application code and do not expose them to untrusted callers. Prefer `DataSource` and its repositories for normal application operations.

## Development

```sh
pnpm typecheck
pnpm --filter @tyorm-project/core test
pnpm --filter @tyorm-project/sqlite test
pnpm --filter @tyorm-project/postgres test
pnpm --filter @tyorm-project/mysql test
```

Database integration tests are excluded by default. To run them, first verify that the databases are disposable, set both database names to `tyorm_test`, and configure non-administrative test users. The default accounts `postgres` and `root` are rejected. The test users should have only the permissions needed within the test database; verify their actual grants separately.

After confirming isolation, explicitly opt in:

```powershell
$env:TYORM_RUN_DB_INTEGRATION = '1'
$env:TYORM_TEST_DATABASE_ISOLATED = '1'
pnpm --filter @tyorm-project/postgres test
pnpm --filter @tyorm-project/mysql test
```

`TYORM_TEST_DATABASE_ISOLATED=1` is an operator confirmation, not an automatic proof that a database is disposable. Keep connection credentials in local, ignored `.env.test` files and never commit them. The PostgreSQL driver's [`.env.test`](packages/drivers/postgres/.env.test) and MySQL driver's [`.env.test`](packages/drivers/mysql/.env.test) settings are loaded by Vitest in test mode. MySQL additionally requires `MYSQL_TEST_DATABASE`; optional connection settings are `MYSQL_TEST_HOST`, `MYSQL_TEST_PORT`, `MYSQL_TEST_USER`, and `MYSQL_TEST_PASSWORD`.

`MySQLConnection.callProcedure` accepts raw values as `IN` arguments and `{ mode: 'in', value }`, `{ mode: 'out' }`, or `{ mode: 'inout', value }` descriptors. When outputs are present, `outputParameters` is aligned with the argument list; positions used for `IN` contain `undefined`.

Run `pnpm --filter @tyorm-project/postgres test` against a dedicated test database to include the PostgreSQL integration suites. The driver's test configuration loads environment settings for Vitest's test mode. See [AGENTS.md](AGENTS.md) for the project roadmap and development conventions.

# `@tyorm/batch`

`@tyorm/batch` is the Rust-backed TyORM batch orchestrator. Rust consumes the CSV source crate directly and owns record validation, rule evaluation, action classification, bounded chunking, work admission, cooperative cancellation, and report accounting. Its TypeScript API invokes injected Core database and external API dispatchers.

The first functional version supports CSV ingestion, ordered rules, and injected database and API dispatchers. The delivery table records the validation scope.

## Install and build

The package requires Node.js 24 or later, pnpm, Rust, and the platform's NAPI build toolchain.

```powershell
pnpm install
pnpm --filter @tyorm/batch build
pnpm --filter @tyorm/batch typecheck
pnpm --filter @tyorm/batch test
```

## API outline

```ts
import { executeBatch } from '@tyorm/batch';

const report = await executeBatch({
    source: { type: 'csv', path: './users.csv' },
    schema: userBatchSchema,
    rules: [
        {
            id: 'send-to-api',
            condition: { operator: 'equals', field: 'operation', value: 'API' },
            action: 'API',
        },
    ],
    defaultAction: 'UPSERT',
    chunkSize: 500,
    concurrency: 4,
    errorPolicy: 'CONTINUE_ON_ERROR',
    dispatchers: {
        database: databaseBatchExecutor,
        api: apiBatchClient,
    },
    signal: abortController.signal,
});
```

Import the schema, executor and report types from `@tyorm/batch`. CSV headers
and rule fields use schema property names. Physical table, schema and column
names are optional. Applications supply dispatchers for their own storage or
API. The TyORM customer import example provides an adapter that maps Core
metadata and calls its PostgreSQL repository.

### Rule operators

The supported operators are `equals`, `notEquals`, `in`, `notIn`, `exists`, `notExists`, `isEmpty`, `isNotEmpty`, `startsWith`, `endsWith`, and `contains`. Operators match case-sensitive strings. The three pattern operators return false for missing fields. An empty pattern matches every present string, including an empty string. Rule evaluation does not coerce, trim, or normalize. Missing fields are distinct from present empty strings. Rules run in declaration order; the first match wins, otherwise `defaultAction` is used. Invalid operands and unknown fields are rejected before processing starts.

An explicitly configured CSV trim policy runs in the source adapter before rule evaluation. It is not an implicit rule-engine transformation.

## Execution and reporting guarantees

- `CONTINUE_ON_ERROR` keeps admitting work after recoverable dispatcher failures.
- `FAIL_FAST` stops reading/admitting work after the first observed dispatcher failure. Already-started dispatchers settle; queued work that never started is reported as `UNDISPATCHED`.
- AbortSignal cancellation is cooperative. It stops further reads/admission, does not cancel remote work or roll back database writes, and waits for started dispatchers. The report carries the original abort reason.
- Item statuses distinguish `SUCCEEDED`, `REJECTED`, `UNKNOWN`, and `UNDISPATCHED`. A chunk-level dispatcher error marks its rows `UNKNOWN`; it does not invent per-record failures. Fatal configuration, protocol, source, and engine errors are job-level errors.
- Schema/type validation failures are recorded as `REJECTED` items and do not count as dispatcher failures.
- No retries, global transaction atomicity, compensation, or exactly-once behavior are provided.
- Reading and admitted work are bounded; returned per-item and per-chunk report history is retained in memory and grows with input size.

## Delivery phases

| Phase | Scope | State |
|---|---|---|
| 0. Contract and semantics | Rust/TypeScript boundary, rules, cancellation, errors, outcomes, non-goals | Complete |
| 1. Rust engine | CSV crate integration, config validation, row conversion, classification, chunking, scheduling, reports | Validated |
| 2. NAPI boundary | Asynchronous open/work/complete/report/cancel/close operations | Validated |
| 3. TypeScript integration | Public API, Core contracts, injected dispatchers, error policies, AbortSignal | Validated |
| 4. Hardening and distribution | Focused security tests, package build, consumer/tarball check, workspace regression and dependency audit | Validated on Windows x64 |
| 5. String rule operators | `startsWith`, `endsWith`, and `contains` | Validated |

### Validation on 2026-12-02

Phase 3 passed Rust formatting, Clippy, native and TypeScript builds, five Rust tests, and ten TypeScript tests. Integration tests cover injected database and API dispatch, fail-fast queue accounting, cancellation with active work, and protocol decoding. The workspace typecheck and test commands passed after building the CSV addon (Core 313, CSV TypeScript 672 with two skipped, SQLite 12, PostgreSQL 124, MySQL 18, and SQL Server 30).

Phase 4 passed five Rust and fifteen TypeScript tests, strict test typechecking, the workspace typecheck and regression, and pnpm audit. The new cases verify that invalid database dispatcher responses stop scheduling and that a CSV header using a physical column name is rejected before dispatch. The packed Batch package included the ESM facade, declarations and Windows x64 addon. An external Node.js 24.22.3 consumer installed the three local tarballs, typechecked and processed a CSV. Other native platforms and real database dispatch remain unverified.


See [batch pipeline architecture and phase status](./batch_pipeline_architecture.md) for the full execution model and decision record.

Phase 5 passed the native and TypeScript build, Rust formatting and Clippy, workspace typechecking, six Rust tests and sixteen TypeScript tests. The integration test exercises the three operators through the public API and verifies first-match precedence. Additional source adapters and streaming reports are deferred. Native bulk database operations belong in Core and the database drivers.

## Report modes

`executeBatch` defaults to `reportMode: 'full'`, which includes per-row outcomes,
chunk outcomes and successful API results. Use `reportMode: 'metrics'` when
you need complete counters and a sample of incidents. This mode omits
successful row and chunk outcomes and successful API result payloads.
It retains at most 100 entries in each of `items`, `chunks` and `errors`,
in the order recorded by the engine. The status, counters, error policy and
dispatch behavior still describe the whole job.

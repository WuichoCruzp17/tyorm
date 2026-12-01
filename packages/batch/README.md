# `@tyorm/batch`

`@tyorm/batch` is the Rust-backed TyORM batch orchestrator. Rust consumes the CSV source crate directly and owns record validation, rule evaluation, action classification, bounded chunking, work admission, cooperative cancellation, and report accounting. Its TypeScript API invokes injected Core database and external API dispatchers.

The package is in **MVP implementation and verification**. This document records the phase plan and current pending checks; it does not mark the module release-ready.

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

The schema and database dispatcher use the public batch contracts from `@tyorm/core`. CSV headers and rule fields use entity property names. The database dispatcher remains responsible for calling Core; this package does not compile SQL or own database connections or transactions.

### Rule operators

The supported operators are `equals`, `notEquals`, `in`, `notIn`, `exists`, `notExists`, `isEmpty`, and `isNotEmpty`. Values compare as exact, case-sensitive strings. Rule evaluation does not coerce, trim, or normalize. Missing fields are distinct from present empty strings. Rules run in declaration order; the first match wins, otherwise `defaultAction` is used. Invalid operands and unknown fields are rejected before processing starts.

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
| 1. Rust engine | CSV crate integration, config validation, row conversion, classification, chunking, scheduling, reports | Implemented; current-tree regression pending |
| 2. NAPI boundary | Asynchronous open/work/complete/report/cancel/close operations | Implemented; current-tree build and lifecycle verification pending |
| 3. TypeScript integration | Public API, Core contracts, injected dispatchers, error policies, AbortSignal | Implemented; integration-test result is unconfirmed |
| 4. Hardening and distribution | Focused security tests, package build, consumer/tarball check, workspace regression and dependency audit | Pending |
| 5. Extensions | New sources, rule operators, streaming report sink, or bulk DB features | Not started; requires separate design approval |

### Current pending errors and checks

The combined native build and TypeScript integration-test command was interrupted before a test result was collected. That run is **unverified**, not a pass and not a confirmed test failure. Changes made afterward also require validation on the final tree.

Before closing the current phase:

1. Re-run `cargo fmt --all -- --check`, `cargo test -p tyorm-batch`, and `cargo clippy -p tyorm-batch --all-targets -- -D warnings`.
2. Rebuild and run `pnpm --filter @tyorm/batch typecheck`, `pnpm --filter @tyorm/batch test:typescript`, and `pnpm --filter @tyorm/batch build`.
3. Fix and document any failing TypeScript integration cases, especially cancellation with active dispatches, `FAIL_FAST` undispatched accounting, and protocol decoding.
4. Run Core and relevant workspace regressions, inspect the package tarball, and compile/use it from an external consumer.
5. Run `pnpm audit` because this package changed manifests and lockfiles. The audit has not yet been run for this change.
6. No real database integration has been run for batch dispatch. Verify dispatcher behavior only in isolated, authorized test environments; do not infer database transaction guarantees from the unit tests.

See [batch pipeline architecture and phase status](./batch_pipeline_architecture.md) for the full execution model and decision record.

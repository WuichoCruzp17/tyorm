# TyORM Batch Architecture

This document describes the architecture, package boundaries, execution flow, and incremental delivery plan for batch processing in **TyORM**. The batch engine owns streaming validation, classification, bounded scheduling, cancellation, and reporting in Rust. TypeScript supplies the public API and injected execution dispatchers; Core and database drivers retain SQL generation, connection, and transaction ownership.

## 1. Architectural Principles

* **Core as the Single Source of Truth:** `@tyorm/core` owns entity metadata, property-to-column mapping, primary key definitions, and transaction lifecycles. Batch components never infer database schemas or bypass parameterized SQL compilation.
* **Modular & Opt-In Sources:** Following TyORM's database driver pattern, ingestion adapters are isolated under `packages/batch-sources/*` using the `@tyorm/batch-<format>` naming convention (starting with `@tyorm/batch-csv`, and extensible to `@tyorm/batch-json` or `@tyorm/batch-xml`). Applications only load the source adapters they need.
* **Defense in Depth:** Format-level validation, structural sanitization, and line-level anomaly detection happen at the ingestion boundary before business rules, chunking, or database execution take place.
* **Separation of Execution Targets:** The batch orchestrator classifies records by operational intent (`INSERT`, `UPDATE`, `UPSERT`, `API`, or `REJECT`) and routes database mutations back to `@tyorm/core` and its TypeScript drivers while dispatching external calls to an injected API client.

## 2. Monorepo Structure

```text
packages/
├── core/                         # (@tyorm/core) Entity metadata, SQL AST, DataSource, transactions
├── drivers/                      # TypeScript database drivers (postgres, mysql, sqlite, sqlserver)
├── batch/                        # (@tyorm/batch) Rust batch engine & TS bindings (rules, classification, chunking)
└── batch-sources/                # Pluggable ingestion adapters implemented in Rust
    ├── csv/                      # (@tyorm/batch-csv) First line of defense for streaming CSV ingestion
    ├── json/                     # (@tyorm/batch-json) Future JSON batch source
    └── xml/                      # (@tyorm/batch-xml) Future XML batch source
```

### Package Responsibilities

| Package | Runtime | Primary Responsibilities |
| :--- | :--- | :--- |
| **`@tyorm/core`** | TypeScript | Provides entity metadata, resolves mutations, and manages connection pools and transactions. |
| **`@tyorm/drivers/*`** | TypeScript | Executes compiled single and multi-row mutations over active database connections (`PostgreSQL`, `MySQL`, `SQLite`, `SQL Server`). |
| **`@tyorm/batch-csv`** | Rust | **First line of defense.** Streams CSV input with backpressure, detects formatting/encoding errors, normalizes values, and flags suspicious characters or structural anomalies with exact line traceability. |
| **`@tyorm/batch`** | Rust + TypeScript | Rust reads the CSV crate directly, validates and classifies records, applies backpressure and concurrency limits, and records outcomes. TypeScript adapts chunks to injected Core database/API dispatchers and exposes the public package API. |

## 3. Batch Pipeline Diagram

```mermaid
flowchart LR
    classDef tsNode fill:#eef2ff,stroke:#4f46e5,stroke-width:1.5px,color:#1e1b4b,rx:6,ry:6
    classDef rustNode fill:#fff7ed,stroke:#ea580c,stroke-width:1.5px,color:#431407,rx:6,ry:6
    classDef targetNode fill:#ecfdf5,stroke:#059669,stroke-width:1.5px,color:#064e3b,rx:6,ry:6
    classDef reportNode fill:#f8fafc,stroke:#475569,stroke-width:1.5px,color:#0f172a,rx:6,ry:6

    subgraph TS_CORE["@tyorm/core (TypeScript)"]
        M["OrmMetadataModel"]:::tsNode --> S["BatchEntitySchema &<br/>Batch Contracts"]:::tsNode
    end

    subgraph RUST_SOURCE["@tyorm/batch-csv (Rust)"]
        SRC["CSV File / Stream"]:::rustNode --> PARSE["Stream Parse, Normalize &<br/>Flag Anomalies"]:::rustNode
    end

    subgraph RUST_BATCH["@tyorm/batch (Rust)"]
        VAL["Validate Business Rules<br/>& Entity Schema"]:::rustNode
        CLS["Classify Actions<br/>(INSERT / UPDATE / API / REJECT)"]:::rustNode
        CHK["Partition into Chunks &<br/>Control Concurrency"]:::rustNode
        VAL --> CLS --> CHK
    end

    subgraph EXEC_TARGETS["Execution & Persistence"]
        CORE_EXEC["@tyorm/core + TS Drivers<br/>(Parameterized SQL & Tx)"]:::tsNode
        DB[("Database<br/>PG / MySQL / SQLite / MSSQL")]:::targetNode
        API_CLIENT["Injected API Client"]:::targetNode
        EXT_API["External Service / API"]:::targetNode
        CORE_EXEC --> DB
        API_CLIENT --> EXT_API
    end

    REP["Consolidated<br/>BatchExecutionReport"]:::reportNode

    S --> VAL
    PARSE -->|"RawBatchRecord + Line Info"| VAL
    CHK -->|"DB Chunks"| CORE_EXEC
    CHK -->|"API Chunks"| API_CLIENT
    CLS -.->|"Rejected Rows"| REP
    DB -.->|"Affected Rows & Errors"| REP
    EXT_API -.->|"API Outcomes & Errors"| REP
```

## 4. Execution Lifecycle & Data Flow

The pipeline follows a strict, five-stage lifecycle starting from `@tyorm/core`:

```mermaid
sequenceDiagram
    autonumber
    participant App as Application
    participant Core as @tyorm/core + Driver (TS)
    participant Source as @tyorm/batch-csv (Rust)
    participant Batch as @tyorm/batch (Rust)
    participant API as Injected API Client

    App->>Core: Resolve entity metadata & batch contracts
    Core-->>Batch: Provide serializable Entity Schema & DB executor
    App->>Batch: Start batch job with source stream & options
    loop Streaming Ingestion with Backpressure
        Batch->>Source: Request next normalized record batch
        Source-->>Batch: Emit records with line numbers & anomaly flags
        Batch->>Batch: Apply business rules & classify actions
        Batch->>Batch: Group into bounded chunks
        par Concurrent Target Dispatch
            Batch->>Core: Execute DB chunk (within transaction if configured)
            Core-->>Batch: Return affected row counts or chunk errors
        and
            Batch->>API: Dispatch API chunk
            API-->>Batch: Return API outcomes or failures
        end
    end
    Batch-->>App: Return Consolidated Batch Execution Report
```

### Stage Breakdown

1. **Contract & Metadata Extraction (`@tyorm/core`):**
   Before ingestion begins, `@tyorm/core` extracts a lightweight, serializable schema from `OrmMetadataModel` containing physical column names, property mappings, data types, nullability, and primary key definitions.
2. **First-Line Defense (`@tyorm/batch-csv`):**
   The Rust CSV adapter reads the input stream incrementally. It catches malformed rows, column count mismatches, invalid character encodings, and control or suspicious character patterns. Instead of crashing on corrupt rows, it attaches structured anomaly metadata and exact source line numbers to each record.
3. **Validation, Classification & Chunking (`@tyorm/batch`):**
   The Rust batch engine validates incoming records against business rules and the entity schema. Valid records are classified into operational buckets (`INSERT`, `UPDATE`, `UPSERT`, or `API`), while invalid records are routed to `REJECT`. Items are grouped into size-bounded chunks calibrated to database parameter limits and concurrency settings.
4. **Target Execution (`@tyorm/core` + Drivers & Injected API Client):**
   * **Database Path:** Chunks return to TypeScript through the NAPI boundary; the injected dispatcher delegates SQL generation and database operations to Core/drivers. Transaction ownership remains with that dispatcher/Core. This package does not promise global transaction atomicity.
   * **External API Path:** Chunks marked for external synchronization are dispatched through the caller-supplied API client under the same concurrency and error-handling policy (`FAIL_FAST` or `CONTINUE_ON_ERROR`).
5. **Consolidated Reporting:**
   Once started dispatches settle, `@tyorm/batch` returns metrics and per-item outcomes with exact source positions. A rejected chunk-level dispatch is recorded as `UNKNOWN` for its items, not as a fabricated per-row failure. Queued work stopped by fail-fast or cancellation is `UNDISPATCHED`; fatal job errors and chunk errors remain distinct.

   ## 5. Delivery phases

   The package is delivered incrementally. A phase is not considered complete until its listed validations have passed; implementation progress is not release readiness.

   | Phase | Deliverable | Status |
   | :--- | :--- | :--- |
   | **0 — Contracts and execution semantics** | Agree on the Rust/TypeScript boundary, declarative rule operators, error policies, cancellation, reporting, and explicit non-goals. | **Complete** — requirements confirmed with the maintainer on 2026-12-01. |
   | **1 — Rust pipeline core** | Depend directly on the Rust CSV crate; compile/validate job configuration once; map CSV records to entity properties; validate scalar values; classify ordered rules; form bounded action chunks; enforce in-flight limits; retain source positions and report partial results. | **Validated.** |
   | **2 — NAPI interoperability** | Open/read/complete/cancel/close operations run as NAPI tasks; use a cooperative cancellation flag; return bounded work and reports across the binding boundary. | **Validated.** |
   | **3 — TypeScript API and dispatchers** | Expose `executeBatch`, validate public options, map Core schema/contracts, invoke injected database and API dispatchers, enforce explicit error policies, preserve API results and the original abort reason. | **Validated.** |
   | **4 — Security, packaging, and consumer validation** | Run focused adversarial tests, package/build/typecheck and workspace regressions, inspect the tarball, and verify an external TypeScript/Node consumer. Review the dependency audit because manifests and lockfiles changed. | **Validated on Windows x64.** |
   | **5 — String rule operators** | Add `startsWith`, `endsWith`, and `contains` for the first functional version. | **Validated.** |

   ### Phase 3 — Integration and verification

   Work in this phase adds the Rust crate `tyorm-batch`, the npm package `@tyorm/batch`, and Core's public batch contract exports. The Rust session owns record processing and work admission.    Each dispatch slot is reserved by Rust before TypeScript invokes a dispatcher; configured `concurrency` therefore cannot be exceeded by the public scheduler. Database requests contain property-keyed values and are passed to `BatchDbExecutor`; SQL and transaction policy stay outside the batch engine.

   #### Accepted MVP semantics

   - Rules are evaluated in declaration order; the first matching rule wins, otherwise `defaultAction` applies.
   - The supported operators are `equals`, `notEquals`, `in`, `notIn`, `exists`, `notExists`, `isEmpty`, `isNotEmpty`, `startsWith`, `endsWith`, and `contains`. String comparisons and pattern matching are case-sensitive. An empty pattern matches any present string. The pattern operators return false for missing fields. The rule evaluator performs no trim, case normalization, coercion, or null conversion. Missing and empty fields differ; `notEquals`/`notIn` do not match a missing field.
   - Rule/operator fields and operands are validated at job initialization. Invalid configuration stops before record processing.
   - Structural/source and schema validation failures become explicit `REJECTED` item outcomes and do not count as dispatcher failures. An explicit `REJECT` action is likewise a rejection, not a dispatch error.
   - `CONTINUE_ON_ERROR` admits later work after recoverable dispatcher failures. `FAIL_FAST` stops reading/admitting work after the first observed dispatch failure and marks already-queued, unstarted work `UNDISPATCHED`. Already-started dispatches settle before the final report.
   - `AbortSignal` cooperatively stops further reads/admission. Queued unstarted work is not dispatched. Started dispatches are awaited; cancellation does not interrupt remote operations or roll back writes. The report retains the original `signal.reason`.
   - A dispatcher failure reported only for a whole chunk produces chunk-level error data and `UNKNOWN` item outcomes for that chunk. It does not invent per-item failures.
   - Automatic retries, global transaction atomicity, compensation, and exactly-once execution are out of scope.

   #### Validation on 2026-12-02

   Phase 3 passed Rust formatting and Clippy, five Rust tests, the rebuilt NAPI addon, the TypeScript build and typecheck, and ten TypeScript tests. The workspace typecheck and regression passed after rebuilding the local CSV addon.

   Phase 4 verified invalid dispatcher responses and CSV header rejection. The 5 Rust and 15 TypeScript batch tests, workspace regressions, strict typechecking, and pnpm audit passed. The inspected tarball included the ESM facade, declarations, and Windows x64 binary. A fresh external Node.js 24.22.3 installation typechecked and processed a CSV through the packed API. Other native targets and real database dispatch remain unverified.


   Phase 5 passed the native and TypeScript build, Rust formatting, Clippy, workspace typechecking, six Rust tests and sixteen TypeScript tests. Additional source adapters and streaming reports are deferred. Core and drivers own native bulk database operations.

   The batch report currently retains per-item outcomes and chunk summaries in memory. Input reading and work admission are bounded, but report memory grows with the number of input rows. A streaming report sink is a future design decision, not an MVP guarantee.

   ## 6. Public TypeScript usage (MVP)

   ```ts
   import { executeBatch } from '@tyorm/batch';
   import type { BatchEntitySchema, BatchDbExecutor } from '@tyorm/batch';

   const report = await executeBatch({
       source: { type: 'csv', path: './users.csv' },
       schema: userBatchSchema satisfies BatchEntitySchema,
       rules: [
           {
               id: 'api-sync',
               condition: { operator: 'equals', field: 'operation', value: 'API' },
               action: 'API',
           },
       ],
       defaultAction: 'UPSERT',
       chunkSize: 500,
       concurrency: 4,
       errorPolicy: 'CONTINUE_ON_ERROR',
       dispatchers: {
           database: databaseBatchExecutor satisfies BatchDbExecutor,
           api: apiBatchClient,
       },
       signal: abortController.signal,
   });
   ```

   Batch rule fields and CSV headers use Core entity **property names**, not physical SQL column names. A configured `CsvReaderOptions.trim` may normalize source values before they reach the rule evaluator; the evaluator itself never trims or normalizes. CSV field conversion for supported scalar types occurs in the Rust batch engine, while unsupported/custom data types remain strings for the dispatcher to handle.
## Independent package migration

Batch owns its public TypeScript schema, classifications, dispatcher contracts
and reports. Applications may use an in-memory dispatcher and a schema with
only logical property names. The TyORM integration maps entity metadata to those
contracts and delegates writes to Core and its database driver. Core continues
to export its existing batch contracts for its own consumers.

This phase removes the dependency on Core from Batch. The package name and
the CSV dependency remain in place for the repository extraction phase.

Validation on 2026-12-02 used a fresh external Windows x64 application with
the Batch and CSV tarballs. TypeScript compiled the consumer, and Node.js
processed two records with an in-memory dispatcher. Core was absent from
the installation. The TypeScript consumer used the ESNext.Disposable
library for the CSV package declarations. Seven Rust tests, eighteen Batch
TypeScript tests, workspace typechecking, and six customer example tests
passed, including the isolated PostgreSQL integration.

The TyORM PostgreSQL example now consumes Ferron from a local tarball.
Core continues to map entity metadata and own transactional writes. The
integration passed an isolated PostgreSQL 17 run, including a synthetic
20,000-row HTTP load. A follow-up Datablist run saved two million rows in
20,000 chunks with zero failures and a sampled RSS peak of 184.93 MiB
versus 185.96 MiB before migration. A second Ferron run saved the same number of rows in approximately 3 min 16 s, with a sampled RSS peak of 201.29 MiB. See the [customer import results](../../examples/customer-import-postgres/README.md#validación-después-de-migrar-a-ferron).

# CSV adapter architecture

[Back to README](../README.md) · [Benchmarks](BENCHMARKS.md)

## Purpose and boundaries

The CSV adapter is an opt-in ingestion component under `packages/batch-sources/csv`. Rust owns format-level processing and resource management. TypeScript owns the application-facing integration. The wider TyORM design keeps entity metadata, parameterized SQL and transaction management in `@tyorm/core`; the planned `@tyorm/batch` orchestrator will classify records and dispatch work. CSV does not infer database schemas or execute mutations.

```mermaid
flowchart TD
    A[Node.js consumer] --> B[NativeCsvSession]
    A -. future .-> F[CsvSource facade]
    F -.-> B
    B --> C[NAPI-RS async tasks]
    C --> D[NativeSessionHandle]
    D --> E[CsvSession]
    E --> R[CsvReader]
    R --> X[Decoded file stream]
    E --> Y[Chunks and statistics]
    Y --> C
    A -. future .-> O[Batch orchestrator]
    O -.-> Q[TyORM core and drivers]
    O -.-> Z[Injected API client]
```

Solid lines show the native ingestion path; dashed lines indicate planned integration. The application pulls data through the binding; the orchestrator is not required to use the CSV reader today.

## Components

| Layer | Responsibility |
|---|---|
| Contracts | Options, positions, anomalies, records, headers, chunks, session states and statistics |
| Errors | Core `CsvError` and `CsvResult` |
| Encoding | BOM detection, explicit encoding selection, decoded reader |
| Reader | CSV parsing, header handling, expected width, position tracking |
| Validation | Options, headers, record structure, resource limits and anomaly policy |
| Normalization | In-place trimming without domain coercion |
| Streaming | Session, chunk builder, pending record, cancellation token, statistics |
| Bindings | Native DTOs, error transport, session handle, control state and async tasks |

The Rust core is independent of NAPI-RS. The binding layer translates contracts and schedules blocking work through native asynchronous tasks. The crate supports `cdylib` for the addon and `rlib` for Rust consumers and tests.

## Record processing pipeline

```mermaid
flowchart TD
    A[Open file and validate options] --> B[Detect BOM and decode]
    B --> C[Parse CSV record]
    C --> D{Header record?}
    D -->|Yes| E[Resolve and validate headers]
    E --> C
    D -->|No| F[Track position and expected width]
    F --> G[Validate original field values]
    G --> H{Error policy allows delivery?}
    H -->|No| I[Fail session]
    H -->|Yes| J[Normalize fields]
    J --> K[Chunk builder]
    K --> L[Native DTO conversion]
    L --> M[JavaScript consumer]
```

The reader uses the Rust `csv` crate with flexible column counts so structural anomalies can be reported rather than rejected automatically. UTF-8, Windows-1252 and UTF-16 LE/BE are supported. BOM conflicts and unsupported encodings are rejected. Auto mode defaults to UTF-8 without a recognized BOM. Headers are resolved once; duplicates, empty names and disallowed controls are rejected. Original header names are retained when normalization changes them.

Record validation checks column counts, field/record size, null bytes, control characters and suspicious Unicode. Warning-only records remain valid. Error-severity records may be delivered under ContinueOnError; fatal anomalies always reject. Validation occurs before field trimming so normalization cannot hide an original violation.

## Pull-based streaming and backpressure

```mermaid
sequenceDiagram
    participant JS as TypeScript consumer
    participant N as NAPI-RS
    participant S as Rust session
    participant R as CSV reader
    JS->>N: nextChunk()
    N->>S: worker task
    loop Until record or payload budget / EOF
        S->>R: next_record()
        R-->>S: validated record
    end
    S-->>N: chunk
    N-->>JS: Promise resolves with DTO
    Note over JS: Await downstream processing
    JS->>N: nextChunk()
```

The session emits no empty data chunks. It holds at most one pending record when the next record does not fit the current chunk. A record too large to fit an empty chunk is terminal. The logical chunk payload is the sum of normalized UTF-8 field bytes, not serialized size or total allocated memory. There is no automatic prefetch. Consumers preserve backpressure by awaiting downstream work before pulling again.

A chunk is committed to session statistics only when the Rust builder finishes successfully. Errors discard an unfinished chunk. Delivery counters describe native chunk completion, not acknowledgement by JavaScript or a database transaction. Read counters can exceed delivered counters due to pending or rejected records.

## Session lifecycle

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> Completed: EOF
    Active --> Failed: terminal error
    Active --> Cancelled: cancellation observed
    Active --> Closed: close
    Completed --> Closed: close
    Failed --> Closed: close
    Cancelled --> Closed: close
    Closed --> Closed: repeated close
```

Empty input can start in Completed. Completed returns nullish EOF; Cancelled rejects reads with CSV_CANCELLED; Failed and Closed reject subsequent reads with CSV_SESSION_CLOSED. Terminal transitions drop the reader and pending record. Headers and statistics are retained. Cancel does not overwrite Completed, Failed or Closed.

## Native concurrency

`NativeSessionHandle` shares a mutex-protected session and an atomic control object. The operation guard reserves one ordinary read or metadata operation before scheduling the async task. RAII releases the reservation when the task is dropped. Cancellation and close use a separate control path; the shared cancellation token is set without waiting for the session mutex.

```mermaid
flowchart LR
    JS[JavaScript thread] --> G[Atomic operation guard]
    G --> W[libuv worker task]
    W --> M[Session mutex]
    M --> S[CsvSession]
    JS --> C[Cancel or close request]
    C --> T[Atomic cancellation token]
    T --> S
    C --> CW[Control worker]
    CW --> M
    W --> DTO[Resolve and convert DTO on JS side]
```

Close requests prevent new reads immediately. Physical closure waits for the session mutex, then drops the reader. An in-flight read may complete before cancellation is observed or reject with cancellation/closure. Close completion and operation-guard release are distinct events; metadata may temporarily report busy even after close resolves.

The native control states distinguish Idle, Busy, CloseRequested, BusyClosing, Closing, Closed and ClosedBusy. ClosedBusy preserves the reservation of an outstanding task or metadata operation after physical closure. The control state is distinct from the core session lifecycle. Direct Rust handle calls do not automatically acquire the NAPI operation guard; the mutex still serializes access.

Independent sessions may execute concurrently. The addon does not configure the process-wide libuv pool. Control workers can wait for a mutex and repeated control requests may schedule redundant work; this is a future optimization, not a guarantee of dedicated control capacity.

## Boundary contracts and errors

Native DTOs use decimal strings for Rust counters and positions to avoid JavaScript number precision loss. Options use u32 numeric inputs and string enum names. NAPI tasks compute on workers and resolve results into JavaScript objects; this conversion can consume event-loop time.

The error transport is `TYORM_CSV_ERROR:` followed by JSON with `version: 1`, `code`, `message`, optional `position`, and `details`. Codes cover invalid options, I/O, parser, unsupported/invalid/mismatched encoding, invalid headers, resource limits, rejected records, closed/busy sessions, cancellation and internal errors. Rust error detail and position structures are boxed to keep the error representation compact. Not all parser errors expose structured positions; I/O kind strings are not a stable public enum.

## Resource and correctness limitations

- Field and record limits are validation limits, not strict pre-allocation caps. The parser can allocate before validation; chunk payload excludes allocation overhead, anomalies and JS copies.
- Position offsets refer to decoded UTF-8 excluding BOM; original encoded offsets are not guaranteed. Manual line tracking has known edge cases around blank lines and line terminators.
- The underlying parser is permissive about some malformed CSV syntax. Strict malformed-quote detection is not guaranteed.
- Cancellation is cooperative and cannot interrupt arbitrary blocking I/O. Mutex poisoning is reported as an internal error rather than forcibly recovered.
- Invalid encoding can terminate reading; preceding data in a decoder buffer may not be delivered.
- Stress tests and sampled RSS cannot prove absence of leaks or deadlocks.

## Engineering roadmap

Freeze native functionality after regression verification. Complete the TypeScript facade (validated options, typed errors, AsyncIterable, AbortSignal, deterministic cleanup and public exports), then integrate the batch orchestrator. Preserve the default chunk size of 1,000 based on the current benchmark baseline. Consider strict memory bounds using `csv-core`, precise source positions, profiling, columnar/binary transfer and control-task coalescing after the MVP. Four concurrent sessions is a proposed orchestrator starting point, not a CSV adapter limit.

## Verification

Rust unit and integration tests cover contracts, encoding, headers, anomalies, normalization, chunking, cancellation, errors and concurrency. Vitest covers the native binding and lifecycle. Stress and benchmark suites exercise larger workloads. See [BENCHMARKS.md](BENCHMARKS.md) for measured results and the distinction between test plans and confirmed output.

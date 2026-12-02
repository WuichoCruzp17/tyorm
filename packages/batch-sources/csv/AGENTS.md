# AGENTS.md — TyORM Batch CSV

## 1. Handoff and mission

Status: 2026-11-30. The maintainer confirms phase 10.5.7 is complete and its tests passed. Resume at **10.5.8 — Public Exports & Packaging**. This is a handoff based on development conversations, not a fresh repository audit. Inspect the actual files, git status, generated declarations and test results before editing. Do not treat proposed code or historical test counts as independently verified current repository state.

TyORM is a TypeScript ORM inspired by Java JPA, with multi-database ambitions, decorators, query APIs, explicit DTOs and automatic projections. The batch subsystem adds efficient streaming ingestion and future orchestration. The CSV engine is implemented in Rust and exposed to Node.js through NAPI-RS. Keep the native engine stable while completing its TypeScript public API.

## 2. Repository and environment

- Monorepo: `C:\Proyectos\Tyorm\tyorm` (Windows, PowerShell, VSCode, pnpm).
- CSV package: `packages/batch-sources/csv`, npm name `@tyorm/batch-csv`, Rust crate `tyorm-batch-csv`, version 0.1.0.
- Historical environment: Node 24.22.3, pnpm 10.0.0, Rust/Cargo 1.100.0, NAPI 3.16.3, NAPI CLI 3.11.1, Vitest. Verify installed versions rather than upgrading automatically.
- Root Cargo workspace includes CSV, resolver 3, edition 2024; release opt-level 3, thin LTO, codegen-units 1. CSV library uses `cdylib` and `rlib`; build.rs calls `napi_build::setup()`.
- Rust dependencies include csv, serde, serde_json, thiserror, encoding_rs, encoding_rs_io, napi, napi-derive, napi-build; dev dependencies include tempfile and proptest. Check actual manifests.
- TypeScript uses strict mode, exactOptionalPropertyTypes, noUncheckedIndexedAccess, verbatimModuleSyntax, ES2022, NodeNext, ESNext.Disposable, explicit `.js` relative imports. Test config uses ESNext/Bundler. Node types are required.

## 3. Architectural boundaries

```mermaid
flowchart TD
    App[Application / future batch orchestrator] --> TS[Public TypeScript CsvSource]
    TS --> V[Options validation / typed errors / DTO conversion]
    TS --> I[Async iteration / cancellation / disposal]
    V --> N[NAPI-RS async session bindings]
    I --> N
    N --> R[Rust CsvSession]
    R --> P[Decoder / parser / headers / validation / normalization]
    P --> F[CSV file]
    App --> ORM[TyORM core / database drivers]
```

- `@tyorm/core` owns ORM metadata, SQL compilation/parameterization and transaction semantics. PostgreSQL driver owns database-specific execution.
- CSV owns file decoding, parsing, structural validation, normalization, anomaly reporting, chunking and traceability. It must not perform business classification, SQL writes or API calls.
- `@tyorm/batch` is under active MVP implementation in `packages/batch`. Its Rust engine consumes this crate directly and owns validation, classification (INSERT/UPDATE/UPSERT/API/REJECT), bounded scheduling, cancellation and reporting. TypeScript dispatchers delegate database operations to Core and external API work to injected clients. Check `packages/batch/README.md` for current phase status; do not assume the package is release-ready.
- Rust core must remain independent of NAPI. TypeScript facade must hide native transport details. Use pull-based streaming, no implicit prefetch or unbounded queues.
- Cancellation is cooperative, not forced thread interruption. Cancelling CSV does not roll back a database transaction or abort an unrelated API request.

## 4. Phase ledger

| Phase | Scope | Status |
|---|---|---|
| 1 | Workspace, native addon bootstrap | Complete |
| 2 | Rust contracts and options | Complete |
| 3 | Errors and options validation | Complete |
| 4 | Streaming CSV parser | Complete |
| 5 | Header resolution and metadata | Complete |
| 6 | Encoding detection and decoding | Complete |
| 7 | Record validation and anomaly policy | Complete |
| 8 | Normalization | Complete |
| 9 | Sessions, chunks, statistics, cancellation token | Complete |
| 10.1–10.3 (also called 10.1/10.2/10.3 or 10.1 native DTOs etc.) | Native DTOs, structured errors, asynchronous sessions | Complete |
| 10.4.1 | Native session controller | Complete |
| 10.4.2 | Cooperative cancellation | Complete |
| 10.4.3 | Expose cancel/isBusy | Complete |
| 10.4.4 | Safe asynchronous close | Complete |
| 10.4.5 | Concurrency/race regression tests | Complete |
| 10.4.6 | Stress tests and benchmarks | Benchmark runs confirmed; historical automated stress summary not available |
| 10.5.1 | Public TS contracts | Complete |
| 10.5.2 | TS options validator | Complete |
| 10.5.3 | Typed errors and native protocol decoder | Complete |
| 10.5.4 | CsvSource and native DTO adapter | Complete |
| 10.5.5 | AsyncIterable and backpressure | Complete |
| 10.5.6 | AbortSignal integration | Complete |
| 10.5.7 | Automatic resource management | Complete, maintainer confirmed |
| 10.5.8 | Public exports and packaging | Complete |
| 10.5.9 | Consolidated unit and integration tests | Complete |
| 10.6 | Public facade integration | Complete |
| 11 | Full integration and release readiness | Complete |
| 12 | Profiling and optimization | Complete |
| 12.1 | Technical debt review | Complete |
| 12.2 | Traceability and strict syntax hardening | Complete |
| 12.3 | Hard memory limits and long-duration profiling | Complete |

10.5 progress: 7/9 blocks (77.8%). Do not restart completed phases. The earlier native DTO/error/session blocks were also referred to as 10.1–10.3 within phase 10; preserve existing repository numbering if it differs. Existing tests in completed blocks do not eliminate the final cross-layer regression phase.

## 5. Rust engine contracts and behavior

### Options

| Option | Default |
|---|---|
| delimiter | comma |
| quote | double quote |
| escape | absent |
| double_quote | true |
| has_headers | true |
| encoding | Utf8 |
| trim | None |
| error_policy | ContinueOnError |
| chunk_size | 1000 |
| max_columns | 1024 |
| max_field_bytes | 1 MiB |
| max_record_bytes | 8 MiB |
| max_chunk_bytes | 16 MiB |

Delimiter, quote and escape must be distinct single ASCII bytes excluding NUL, CR and LF. Positive limits; field <= record <= chunk. Public TS numeric inputs must fit unsigned 32-bit integers. Unknown TS options are stripped, undefined means omitted, null is rejected.

Encoding: Utf8, Windows1252, Utf16Le, Utf16Be, Auto. Auto detects BOM or defaults to UTF-8; it is not heuristic detection. Strip BOM, reject mismatched requested/detected encoding and unsupported UTF-32. UTF-16 decoding is strict. Trim modes: None, Headers, Fields, All. Validate before trimming; quoted fields can also be trimmed. Never coerce field values into business types.

Headers: reject empty/whitespace-only, control characters and duplicates (case-sensitive), enforce limits, retain original names when normalized. Without headers infer expected column count from first data record. Positions use 1-based data record and physical line numbers, 0-based decoded UTF-8 byte offsets (not original encoded file offsets).

Anomaly severities: Warning, Error, Fatal. Codes: InvalidEncoding, InvalidColumnCount, MissingColumn, UnexpectedColumn, DuplicateHeader, EmptyHeader, MalformedRecord, UnclosedQuote, ControlCharacter, NullByte, SuspiciousCharacter, FieldTooLarge, RecordTooLarge, TooManyColumns. Code presence does not imply every malformed syntax is currently detected. ContinueOnError permits nonfatal invalid records; FailFast rejects first error; Fatal always rejects. NUL and disallowed controls are errors; selected suspicious Unicode characters are warnings.

### Streaming

`CsvReader<R: Read>` wraps decoding and csv ReaderBuilder, flexible records, manual line tracking, header metadata and validation. `CsvSession<R: Read>` owns reader, pending record, statistics, token and state. `CsvChunkBuilder` enforces count and normalized payload byte budget. At most one pending record; no empty chunks; no implicit prefetch. Oversized individual chunk record is terminal. Partial chunk is discarded on terminal error; delivered statistics count committed chunks only. Terminal states release reader/file handle.

States: Active, Completed, Cancelled, Failed, Closed. Completed reads return None; cancelled reads reject Cancelled; failed/closed reads reject SessionClosed. Explicit close is terminal. Statistics: records_read, records_delivered, undelivered_records, valid_records, invalid_records, records_with_warnings, warning_count, error_count, fatal_count, chunks_delivered, payload_bytes_delivered. Undelivered = saturating read minus delivered.

### Native concurrency

`NativeSessionHandle` owns `Arc<Mutex<CsvSession<File>>>` and `NativeSessionControl`. Control states: Idle, Busy, CloseRequested, BusyClosing, Closing, Closed, ClosedBusy. Atomic transitions and RAII operation guards enforce exclusivity; metadata may be read after closure. `CsvCancellationToken` uses shared AtomicBool. Control requests set cancellation without waiting for the session mutex; worker tasks perform physical cancellation/close. NAPI AsyncTask keeps blocking work off JS event loop. A guard may outlive physical closure briefly. Do not introduce blocking waits on the JS thread.

## 6. Native boundary

Generated root `index.js` is the NAPI CommonJS loader; root `index.d.ts` is generated, not hand-maintained. Native API:

```ts
class NativeCsvSession {
  static open(path: string, options?: NativeCsvReaderOptions | null): Promise<NativeCsvSession>;
  nextChunk(): Promise<NativeCsvChunk | null>;
  headers(): Promise<NativeCsvHeaders | null>;
  statistics(): Promise<NativeCsvSessionStatistics>;
  state(): Promise<string>;
  cancel(): Promise<void>;
  close(): Promise<void>;
  isBusy(): boolean;
}
```

Generated declarations were corrected in `src/bindings/session.rs` using explicit `#[napi(ts_return_type = "...")]` where necessary. Keep these annotations. Plain `#[napi]` static open works; `#[napi(factory)]` previously caused AsyncTask ObjectFinalize errors. `#[napi] impl Task` and correct JsValue types are important. Never fix Promise<unknown> by editing generated declarations or casting to any.

Native u64/usize outputs are decimal strings; input numeric options are u32. Structured errors use `TYORM_CSV_ERROR:` followed by JSON `{version:1, code, message, position?, details}`. Codes use `CSV_` prefix: INVALID_OPTION, IO_ERROR, PARSER_ERROR, UNSUPPORTED_ENCODING, INVALID_ENCODING, ENCODING_MISMATCH, INVALID_HEADERS, RESOURCE_LIMIT_EXCEEDED, RECORD_REJECTED, SESSION_CLOSED, SESSION_BUSY, CANCELLED, INTERNAL_ERROR. Details include field/reason, encoding information, byteOffset, resource/limit/actual, ioKind/osErrorCode as applicable. Native error details and optional position are boxed to avoid clippy result-large-err. Preserve protocol compatibility and original causes.

## 7. TypeScript facade

Expected directories under `typescript/`: contracts, validation, errors, native, iteration, cancellation, source. Inspect actual filenames before editing. Public barrel `typescript/index.ts` exports contracts, typed errors, CsvOptionsValidator and CsvSource; native adapter, error decoder, iterator and abort bridge are internal.

- Contracts: CsvEncoding, CsvTrim, CsvErrorPolicy, CsvReaderOptions, CsvSourceOptions (optional signal), ResolvedCsvReaderOptions, CSV_READER_DEFAULTS, CsvPosition, CsvAnomaly, CsvRecord, CsvChunk, CsvHeaders, CsvSessionState, CsvSessionStatistics.
- Public enums are const objects plus union types. Readonly is compile-time unless explicitly frozen. Positions, chunk number, payload bytes and cumulative statistics use bigint; local array counts and column indexes use safe number. Native strings are converted by NativeCsvDtoAdapter.
- CsvOptionsValidator resolves defaults, validates plain objects and options, strips unknown keys and signal before passing native options. CsvOptionValidationError is shared with the typed error hierarchy.
- CsvError carries code, optional position, details and cause. NativeCsvErrorDecoder maps protocol codes, validates payloads and handles unknown errors/protocol versions. TS-only codes CSV_UNKNOWN_NATIVE_ERROR and CSV_PROTOCOL_ERROR.
- CsvSource exposes static open, nextChunk, headers, statistics, state, cancel, close, isBusy, Symbol.asyncIterator and Symbol.asyncDispose. Native synchronous throws and promise rejections are normalized at the boundary.
- CsvAsyncIterator provides exclusive ownership via symbol, no prefetch, no hidden concurrent next queue. Verify exact implementation in iteration directory. A break or consumer exception releases iterator ownership, not source ownership. Reading can resume at current cursor. EOF releases ownership. Concurrent consumers reject busy.
- CsvAbortController validates AbortSignal, observes cancellation rejection immediately, preserves reason and removes listener on abort, EOF or close. Already-aborted signal rejects before native open. Abort during open waits for native open, cancels and closes before rejecting. Independent native failures are preserved. Native cancellation errors retain native cause and currently receive an untyped abortReason property; synthetic cancellation errors use cause for signal.reason.
- cancel and close coalesce calls using cached promises (including failures). close marks terminal immediately, clears iteration owner, disposes signal listener, requests native close. Closed error takes precedence over ownership error. Metadata remains available after close, subject to native guard availability.
- AsyncDisposable delegates directly to close (not an async wrapper, to preserve promise identity). `await using` closes at scope exit, including return/exception. Standard SuppressedError preserves cleanup error in error and original processing error in suppressed. No FinalizationRegistry-based deterministic guarantee.

Target public usage after packaging:

```ts
import { CsvSource, CsvEncoding, CsvTrim, CsvErrorPolicy } from '@tyorm/batch-csv';

async function consume(path: string, signal: AbortSignal) {
    await using source = await CsvSource.open(path, {
        encoding: CsvEncoding.Auto,
        trim: CsvTrim.All,
        errorPolicy: CsvErrorPolicy.ContinueOnError,
        chunkSize: 1000,
        signal,
    });
    for await (const chunk of source) {
        // Await downstream processing before requesting another chunk.
        console.log(chunk.recordCount);
    }
    return await source.statistics();
}
```

## 8. NEXT: phase 10.5.8 — Public Exports & Packaging

First inspect package.json, root generated loader/declarations, napi configuration, tsconfig.json, typescript/package.json, dist output, pnpm workspace and existing consumers. Do not overwrite generated loader or assume a package layout that has not been checked.

Known design: root package currently uses generated CommonJS loader; `typescript/package.json` contains `type: module` to isolate ESM facade. tsc emits to dist; it does not automatically copy that package marker. Without a dist ESM marker (or equivalent deliberate layout), emitted JS may be interpreted incorrectly. Internal native bridge currently references `../../index.js`, which should resolve to root loader from both source and dist/native; verify actual emitted paths.

Acceptance criteria:

- Bare import `@tyorm/batch-csv` resolves public facade JS and declarations, not native-only root declarations.
- Define explicit exports, types and module format; decide whether CommonJS public consumption is supported or intentionally unsupported. Do not claim dual format without testing it.
- Preserve native loader resolution and platform binary loading; check NAPI build regeneration does not undo package settings. Consider explicit native subpath only if needed for compatibility; keep internal implementation paths private.
- Make build reproducible and cross-platform: compile TS, create/copy ESM package marker if required, ensure native addon built for target, avoid stale dist. Keep native and TS build scripts clearly named.
- Inspect npm/pnpm pack contents: facade JS/declarations, required package markers, loader, appropriate binary or platform optional dependencies, README/license. Exclude tests, local fixtures, secrets, target and unnecessary build artifacts. Do not publish automatically.
- Test a real workspace consumer and an isolated packed-package consumer, not only relative source imports. Verify runtime import, typecheck, actual CSV reading, bigint DTOs, typed errors, AbortSignal and await using. Test missing native binary diagnostics and platform packaging assumptions.
- Check named ESM import of generated CJS loader; if unsupported, use a deliberate compatible bridge such as createRequire with type-only declarations. Consider lazy native loading for contract-only imports; do not introduce unrelated refactors without evidence.
- Update user-facing README to public API after packaging succeeds; retain architecture and benchmark docs. Document supported Node/TS versions and module formats based on actual tests.

Suggested sequence: inspect -> propose minimal package changes -> implement -> clean build -> pack inspection -> isolated consumer tests -> regression -> commit. No Rust behavior changes expected.

## 9. Remaining roadmap

**10.5.9 — Consolidated tests:** audit existing coverage, add missing boundary/error/DTO/lifecycle cases, verify all test files included in typecheck, test built package as well as source. Prioritize deterministic tests and race-safe assertions. Confirm native and TS regressions, lint and build.

**10.6 — Facade integration:** validate public API in realistic downstream workflows, streaming backpressure, cancellation propagation, error handling, statistics, resource release and multiple sessions. Establish stable public contracts for future orchestrator.

**11 — Full integration/release readiness:** end-to-end scenarios across layers, supported platform matrix, package reproducibility, documentation and compatibility audit. Freeze CSV v0.1.0 only after evidence. Do not conflate CSV completion with implementation of @tyorm/batch.

**12 — Performance and hardening:** profile actual workloads, address strict parser memory bounds and traceability as prioritized, benchmark before/after. Then plan future orchestrator separately with explicit transaction, retry, idempotency and cancellation semantics.

## 10. Technical debt and future considerations

The following are known limitations or review candidates, not authorization to rewrite the engine during packaging.

| Priority (suggested) | Area | Limitation / action |
|---|---|---|
| High | Resource limits | csv StringRecord may allocate before field/record limits are checked. Current chunk budget measures normalized payload, not total heap or NAPI overhead. Consider csv-core incremental parsing for hard limits; bound anomaly count and message size. |
| High | Traceability | Manual line tracking can be inaccurate with blank lines, isolated CR and some CRLF cases. Byte offsets are decoded UTF-8 excluding BOM, not original file offsets. Define and test precise semantics before promising source-byte traceability. |
| High | Syntax validation | csv crate permissiveness may accept malformed/unclosed quotes; anomaly enum is not proof of detection. Add explicit malformed syntax tests and decide strictness policy. |
| High | Cancellation/error lifecycle | Audit read-versus-abort/close races, failed cancellation propagation, and listener disposal on terminal failure/manual cancel. Existing listener may remain after read failure until abort/close. A successful concurrent read may still deliver a chunk. |
| High | Packaging | ESM/CJS boundary, generated declaration stability, native binary distribution and isolated consumer tests remain pending. |
| Medium | Numeric protocol | JS regex `$` can accept a trailing newline in decimal strings. Audit decoder/adapter canonical u64 validation (e.g. compare BigInt.toString with input), overflow and safe number conversion. |
| Medium | DTO protocol | The TypeScript adapter now validates native anomaly codes and severities against the public enums, with regression tests for unknown values. Semantic invariants, count/array consistency, position bounds and malformed native objects remain to be reviewed. Readonly arrays are not deeply frozen. |
| Medium | Error protocol | Preserve native parser position where possible; ioKind is not stable API. Audit potentially sensitive file paths/record text in errors. Consider typed abortReason and consistent cause semantics. Native snake_case option fields differ from local camelCase. |
| Medium | Encoding | Auto is BOM-only; UTF-16LE BOM followed by NUL can be ambiguous with UTF-32. Strict UTF-16 decoding may discard preceding valid data in same decoder buffer on malformed input. UTF-8/UTF-16 error positions and error classification need review. |
| Medium | Native concurrency | Close/cancel workers may occupy libuv waiting on mutex. Repeated direct native close can spawn tasks; facade coalesces. Physical close may precede guard release, so metadata can temporarily be busy. isBusy is not a cleanup-completion indicator. |
| Medium | Native control cleanup | Older NativeOperationGuard and standalone close guard mechanisms coexist with current controller. Audit references and migrate regression coverage before removing. Direct handle methods can bypass operation guard but still serialize via mutex. Poisoned mutex has no forced recovery. |
| Medium | Resource recovery | Cached close/cancel rejection is terminal at facade level; no retry policy. No deterministic cleanup for abandoned ordinary const sources. Await using or explicit close required. Abort during native open cannot interrupt open itself. |
| Medium | Statistics | Native delivered counts represent committed Rust chunks, not necessarily JS receipt or successful downstream processing. Adapter failure can occur after native commit. Do not equate these with database writes. |
| Medium | Header/record policy | First row determines width without headers; header duplicates case-sensitive; trim can change data intentionally. Revisit configurable schema and suspicious Unicode policy only with explicit requirements. |
| Later | Performance | Profile JS/NAPI conversion, allocation and event loop costs before optimizing. Consider columnar/binary transfer, dedicated worker pool and bounded orchestration concurrency only if measurements justify. |
| Later | Platform support | Windows tested historically; verify Linux/macOS/architectures and package binary delivery before claiming support. File deletion tests are useful but do not prove leak freedom. |

Additional review: hostile Proxy/getter behavior in error decoder; AbortSignal instanceof cross-realm limitation; abort event listener suppression by other listeners (consider Node addAbortListener if needed); release retained signal references after disposal; error handling when both native cancellation and close fail; iterator return while read pending. Verify current code and add targeted tests before changing semantics.

## 11. Benchmark baseline

Historical synthetic benchmark logs: 15 configurations, 45 measured iterations. Approximate results (not fresh measurements):

| Rows/session | Chunk | Sessions | Aggregate rows/s | Peak RSS MiB | Max iteration p99 event loop ms |
|---:|---:|---:|---:|---:|---:|
| 100000 | 100 | 1 | 186744 | 67.6 | 10.5 |
| 100000 | 1000 | 1 | 196958 | 82.8 | 15.3 |
| 100000 | 5000 | 1 | 191344 | 114.7 | 33.7 |
| 100000 | 10000 | 1 | 195347 | 169.1 | 55.0 |
| 1000000 | 5000 | 1 | 202151 | 165.3 | 33.7 |
| 100000 | 1000 | 4 | 246091 | 174.6 | 18.9 |
| 100000 | 1000 | 8 | 244955 | 187.9 | 50.3 |
| 100000 | 1000 | 16 | 249725 | 213.7 | 67.0 |
| 100000 | 1000 | 32 | 242142 | 234.1 | 194.1 |

Keep chunkSize 1000, maxChunkBytes 16 MiB, prefetch 0. Four concurrent sessions is a proposed configurable orchestrator default, not a CSV limit. Changing libuv pool size from 1 to 4 to 8 showed little aggregate throughput change in historical eight-session tests. JS/NAPI conversion bottleneck is a hypothesis, not proven. Synthetic cached data, sampled RSS and short lifecycle timings are not worst-case guarantees or leak proof. See `docs/BENCHMARKS.md` for full matrix and `docs/ARCHITECTURE.md` for architecture if present. Rebenchmark public facade separately from native baseline.

## 12. Validation commands (PowerShell, monorepo root)

```powershell
cargo fmt --all -- --check
cargo check -p tyorm-batch-csv
cargo clippy -p tyorm-batch-csv --all-targets -- -D warnings
cargo test -p tyorm-batch-csv
pnpm --filter @tyorm/batch-csv build
pnpm --filter @tyorm/batch-csv typecheck:ts
pnpm --filter @tyorm/batch-csv typecheck:tests
pnpm --filter @tyorm/batch-csv build:ts
pnpm --filter @tyorm/batch-csv exec vitest run
pnpm --filter @tyorm/batch-csv test
```

`build` historically builds native addon; inspect scripts after packaging changes. Native rebuild is unnecessary for TS-only changes unless validating a clean package. If generated types regress, inspect session.rs annotations, rebuild and inspect root index.d.ts. Do not blindly cargo clean.

Focused TS tests include public-contracts, csv-options-validator, csv-errors, native-csv-error-decoder, native-csv-dto-adapter, csv-source, csv-async-iterator, csv-source-iteration, csv-abort-controller, csv-source-abort, csv-resource-management, csv-source-disposal (all `.test.ts` under tests). Native session, cancellation, close, concurrency and stress suites also exist. Verify names on disk.

```powershell
$previousPoolSize = $env:UV_THREADPOOL_SIZE; try { $env:UV_THREADPOOL_SIZE = '1'; pnpm --filter @tyorm/batch-csv exec vitest run tests/csv-source-disposal.test.ts tests/csv-source-abort.test.ts; if ($LASTEXITCODE -ne 0) { throw 'Single-worker regression failed' } } finally { if ($null -eq $previousPoolSize) { Remove-Item Env:UV_THREADPOOL_SIZE -ErrorAction SilentlyContinue } else { $env:UV_THREADPOOL_SIZE = $previousPoolSize } }
```

Historical stress scripts: test:stress, test:stress:rust, test:stress:rust:heavy, benchmark. Heavy TS tests opt in with TYORM_HEAVY_STRESS=1; Rust million-row test ignored by default. Inspect benchmark CLI before invoking. Use semicolons in PowerShell one-line commands. Do not leave environment overrides behind.

## 13. Agent working rules and commits

1. Inspect repository instructions (including parent AGENTS.md), git status, relevant implementation and tests. Preserve user changes. Do not reset or overwrite unrelated files.
2. Work one phase at a time. Explain proposed design and tradeoffs in Spanish to maintainer; keep code, identifiers, comments, technical docs and commits in English.
3. Prefer focused changes, no speculative abstractions or new dependencies. Maintain strict typing, no any escape hatches, no manual generated declaration edits, no hidden prefetch.
4. Add tests with implementation. Cover failure paths and cleanup. Use deterministic synchronization rather than arbitrary sleeps for concurrency tests. Do not weaken assertions merely to pass.
5. Report actual commands and results, distinguish passed/skipped/not run. If unable to run locally, say so. Do not fabricate test counts or claim repository verification from this document.
6. At end of every phase provide English Conventional Commit title and descriptive body, changed files, validation results, limitations and next phase. Do not commit/push/publish without authorization. Update phase ledger only after confirmation.

Suggested commit for completed 10.5.7 (if not already committed):

```text
feat(batch-csv): add deterministic asynchronous resource management

Implement AsyncDisposable and await-using support, consolidate source
closure, invalidate iterator ownership, preserve cleanup errors, and
add resource lifecycle regression tests.
```

Proposed title for 10.5.8 (adjust to actual implementation):

```text
feat(batch-csv): expose public TypeScript API and package distribution
```

Suggested body after verification: expose stable package entry points, preserve native loader compatibility, package emitted JavaScript and declarations, validate workspace and packed consumers, and document supported runtime/module formats.

## 14. First action for the next agent

Read this handoff and the actual package manifests, tsconfigs, public barrel, native bridge, generated loader and declarations. Inspect current git diff and existing packaging tests. Report discrepancies between this document and repository reality. Then implement phase 10.5.8 only, with explicit acceptance criteria from section 8. Leave the validated Rust engine unchanged unless a demonstrated packaging blocker requires a minimal native build configuration fix.

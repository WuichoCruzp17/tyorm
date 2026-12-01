# TyORM Batch CSV

`@tyorm/batch-csv` is a Rust-powered, asynchronous CSV ingestion adapter for Node.js and TypeScript. It reads files incrementally, validates and normalizes records, and delivers bounded logical chunks through NAPI-RS.

**Version:** 0.1.0 (development). The package publishes an ESM TypeScript facade and the
native NAPI-RS loader for the current platform build.

## Documentation

- [Architecture and internals](docs/ARCHITECTURE.md)
- [Performance benchmarks and stress testing](docs/BENCHMARKS.md)

## Build and installation

From the TyORM monorepo root, with Node.js, pnpm, Rust and the platform's native build toolchain installed:

```powershell
pnpm install
pnpm --filter @tyorm/batch-csv build:package
```

`build:package` rebuilds the native addon, compiles the TypeScript facade to `dist`, and
creates the ESM marker required by Node.js. The public package entry is ESM only.
CommonJS `require('@tyorm/batch-csv')` is intentionally not supported.

The recorded benchmark environment uses Node.js v24.22.3 on Windows x64. Other
platform builds require validation. In a consuming workspace package, declare
`"@tyorm/batch-csv": "workspace:*"` in dependencies. For a packed package, install the
generated `.tgz` with npm or pnpm.

The native binary is packaged with the main package for the platform build in use.
Cross-platform binary distributions require the corresponding platform artifact and
optional platform package setup before publication.

## Supported runtime and package matrix

The package is validated with Node.js 24 and ESM imports. Node.js versions earlier
than 24 are not guaranteed. The public package entry intentionally does not support
CommonJS `require()`.

| Platform | Status |
|---|---|
| Windows x64 (MSVC) | Validated |
| Windows arm64 / ia32 | Build support not yet validated |
| Linux x64 / arm64 | Build support not yet validated |
| macOS x64 / arm64 | Build support not yet validated |
| WASI | Loader support exists; not validated as a published package |

Release checks do not publish artifacts. The release owner must run
`pnpm --filter @tyorm/batch-csv release:check`, inspect the generated tarball and
publish only after cross-platform binary evidence exists.

## Quick start

Given `customers.csv`:

```csv
id,name,email
1,Alice,alice@example.com
2,Bob,bob@example.com
```

```ts
import { CsvSource, CsvEncoding, CsvTrim, CsvErrorPolicy } from '@tyorm/batch-csv';

await using source = await CsvSource.open('./customers.csv', {
    encoding: CsvEncoding.Auto,
    trim: CsvTrim.All,
    errorPolicy: CsvErrorPolicy.ContinueOnError,
    chunkSize: 1000,
});

const headers = await source.headers();
console.log(headers?.names);

for await (const chunk of source) {
    for (const record of chunk.records) {
        if (!record.valid) {
            console.warn(record.position, record.anomalies);
            continue;
        }
        // Await downstream work before requesting the next chunk.
        console.log(record.values);
    }
}
console.log(await source.statistics());
```

All field values remain strings. Convert IDs, dates, amounts and other domain types in the consumer. Structural validity is not business validity. Do not interpolate CSV values into SQL; use TyORM's parameterized execution layer.

## Reader options

The native options use camelCase names and case-sensitive enum strings.

| Option | Default | Meaning |
|---|---|---|
| `delimiter` | `,` | Single ASCII delimiter |
| `quote` | `"` | Single ASCII quote |
| `escape` | unset | Optional single ASCII escape |
| `doubleQuote` | `true` | Interpret doubled quotes |
| `hasHeaders` | `true` | First record contains headers |
| `encoding` | `Utf8` | `Utf8`, `Windows1252`, `Utf16Le`, `Utf16Be`, `Auto` |
| `trim` | `None` | `None`, `Headers`, `Fields`, `All` |
| `errorPolicy` | `ContinueOnError` | `ContinueOnError` or `FailFast` |
| `chunkSize` | 1,000 | Maximum records per chunk |
| `maxColumns` | 1,024 | Column validation limit |
| `maxFieldBytes` | 1,048,576 | Field validation limit |
| `maxRecordBytes` | 8,388,608 | Record validation limit |
| `maxChunkBytes` | 16,777,216 | Normalized field payload budget |

Numeric options should be positive integers within the unsigned 32-bit range. Field limit ≤ record limit ≤ chunk limit. Delimiter, quote and escape must be distinct and cannot be NUL, CR or LF. The native boundary may coerce invalid JavaScript numbers; validate untrusted options before calling it.

`Auto` detects supported BOMs and otherwise uses UTF-8; it does not guess legacy encodings. Specify `Windows1252` explicitly when needed. Trimming is Unicode-aware and applies to quoted fields as well. Duplicate or empty headers are rejected; header matching is case-sensitive. Without headers, expected width is inferred from the first data record.

```ts
const session = await NativeCsvSession.open('./legacy.csv', {
    delimiter: ';',
    encoding: 'Windows1252',
    hasHeaders: false,
});
try {
    console.log(await session.nextChunk());
} finally {
    await session.close();
}
```

## Session API

| Method | Result / behavior |
|---|---|
| `NativeCsvSession.open(path, options?)` | Promise of a session |
| `nextChunk()` | Promise of a chunk, or nullish at EOF |
| `headers()` | Promise of header metadata, or nullish without headers |
| `statistics()` | Promise of cumulative statistics |
| `state()` | Promise of state name |
| `cancel()` | Promise of cooperative cancellation completion |
| `close()` | Promise of resource closure; repeatable |
| `isBusy()` | Synchronous operation-guard status |

Only one ordinary operation per session may be outstanding. Await reads and metadata calls sequentially; separate sessions can run concurrently. Cancellation and close are control operations that can overlap a read. Do not use `isBusy()` as a lock or as proof of physical closure.

## Data contracts

A chunk exposes `chunkNumber`, `records`, `payloadBytes`, `recordCount`, `validCount`, and `invalidCount`. A record exposes `position`, `values`, `anomalies`, `valid`, and `hasAnomalies`. Positions contain `recordNumber`, `lineStart`, `lineEnd`, and `byteOffset`. Counts and positions are decimal strings to preserve Rust integer precision; use `BigInt` for arithmetic. Record and line numbers are one-based; byte offsets refer to the decoded stream, not necessarily the original file. See architecture limitations for line tracking.

Header metadata includes `names`, `originalNames`, `count`, `wasNormalized`, and `normalizedCount`. Statistics include records read/delivered, valid/invalid records, warning/error/fatal counts, records with warnings, chunks delivered, payload bytes delivered, and undelivered records.

## Cancellation and cleanup

```ts
const session = await NativeCsvSession.open('./customers.csv');
try {
    const reading = session.nextChunk();
    const results = await Promise.allSettled([reading, session.cancel()]);
    if (results[1].status === 'rejected') throw results[1].reason;
    // The read may have completed before cancellation took effect.
    console.log(results[0], await session.state());
} finally {
    await session.close();
}
```

Cancellation is cooperative, not an interrupt for blocked OS reads. A cancelled
session cannot resume. Close in `finally`, including after EOF or errors. Metadata
remains available after close once outstanding guards have cleared.

## Public facade integration contract

The public `CsvSource` API is the application-facing boundary. It provides:

- pull-based `for await` iteration with no implicit prefetch;
- exclusive iterator ownership while iteration is active;
- `AbortSignal` propagation through cooperative native cancellation;
- typed native, option, encoding, record and lifecycle errors;
- bigint statistics and source state without mapping database writes;
- explicit or `await using` cleanup, with coalesced close/disposal calls;
- independent cursors and cancellation scopes across multiple open sources.

Processing is downstream-owned: await database or API work before requesting the
next chunk. Breaking a `for await` loop or throwing a consumer error releases
iteration ownership without silently closing the source. `await using` closes the
source at scope exit. A source that reaches EOF remains open until explicitly
closed or disposed.

```ts
await using source = await CsvSource.open('./customers.csv', {
    chunkSize: 1000,
    signal,
});

for await (const chunk of source) {
    await processDownstreamChunk(chunk);
}

const statistics = await source.statistics();
```

## Error handling

Native errors use the `TYORM_CSV_ERROR:` prefix followed by a versioned JSON payload. Catch both synchronous binding errors and rejected promises.

```ts
try {
    const session = await NativeCsvSession.open('./missing.csv');
    await session.close();
} catch (error: unknown) {
    const prefix = 'TYORM_CSV_ERROR:';
    if (!(error instanceof Error) || !error.message.startsWith(prefix)) {
        throw error;
    }
    const payload = JSON.parse(error.message.slice(prefix.length));
    if (payload.version !== 1) throw error;
    console.error(payload.code, payload.message, payload.details);
}
```

`ContinueOnError` delivers recoverable invalid records with anomalies; it does not suppress fatal parser, encoding, resource or I/O failures. `FailFast` rejects error-severity records. A failed chunk is not partially delivered. Avoid logging sensitive record or file details in production.

## Performance and development

The recorded Windows x64 baseline processed one million synthetic records in about 4.95 seconds (202,151 records/s). The highest measured configuration averaged 251,749 records/s. These are local observations, not guarantees. Start with chunks of 1,000 and tune using [benchmark results](docs/BENCHMARKS.md).

```powershell
cargo test -p tyorm-batch-csv
cargo clippy -p tyorm-batch-csv --all-targets -- -D warnings
pnpm --filter @tyorm/batch-csv build
pnpm --filter @tyorm/batch-csv test:stress
pnpm --filter @tyorm/batch-csv benchmark --records 100000 --chunk 1000 --sessions 1 --iterations 3
```

## Scope and roadmap

The adapter handles format-level ingestion only. Entity mapping, business validation, SQL generation, transactions and external API dispatch belong to downstream TyORM components. The native engine is a candidate for feature freeze pending final regression confirmation. The public TypeScript facade, its integration tests and packaging validation remain pending.

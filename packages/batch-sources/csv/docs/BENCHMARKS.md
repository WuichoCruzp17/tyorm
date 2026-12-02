# Performance and stress testing

[Back to README](../README.md) · [Architecture](ARCHITECTURE.md)

## Fresh profiling baseline — November 30, 2026

The benchmark script was rerun on commit `59f021520882` with Node.js
`v24.22.3`, Windows x64, four libuv workers and an AMD Ryzen 5 2600.

| Configuration | Average rows/s | Average ms | Average MiB/s | Peak RSS MiB | Iteration P99 range |
|---|---:|---:|---:|---:|---:|
| 100,000 rows, chunk 1,000, 1 session | 146,672 | 684.526 | 10.009 | 82.422 | 16.507–18.252 ms |
| 1,000,000 rows, chunk 5,000, 1 session | 192,698 | 5,192.405 | 13.885 | 165.363 | 30.327–41.779 ms |

The million-row run remained close to the historical 202,151 rows/s baseline.
The smaller 100k run was lower than its historical run, so it is not evidence
of a regression by itself: cache, system load and hardware are not identical.
No motor change is justified by this comparison alone.

The heavy Rust million-row stress test passed in 1.71 seconds. Regular and
heavy TypeScript stress suites also passed.

## Baseline — November 30, 2026

Source: supplied console transcript of 15 benchmark invocations (45 measured iterations). Values below are recalculated from the original iteration rows, not estimates from charts. Environment: Node.js v24.22.3, Windows x64, native release benchmark workflow; CPU, RAM and storage specifications were not recorded. Each invocation uses one warmup and three measured iterations. Synthetic six-column CSV files contain 100,000 records (6.82 MiB) or one million records (72.06 MiB). Concurrent sessions read the same file independently.

The benchmark measures opening, decoding, parsing, validation, normalization, chunk construction, native-to-JavaScript conversion, consumption, statistics and closure. Fixture generation is excluded. Throughput is logical input MiB/s, not physical disk bandwidth. RSS is sampled process memory, including native and JS allocations. P99 is measured per iteration; the table reports the largest iteration P99, not a pooled percentile.

## Complete benchmark matrix

| Run | Rows/session | Chunk | Sessions | libuv workers | Mean rows/s | Mean ms | Mean MiB/s | Peak RSS MiB | Max P99 ms | Max delay ms |
|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | 100,000 | 1,000 | 1 | 4 (default) | 196,958 | 507.73 | 13.44 | 82.79 | 15.30 | 15.30 |
| 2 | 1,000,000 | 5,000 | 1 | 4 (default) | 202,151 | 4,947.13 | 14.57 | 165.27 | 33.69 | 39.39 |
| 3 | 100,000 | 1,000 | 8 | 4 (default) | 248,864 | 3,214.99 | 16.98 | 188.87 | 35.36 | 44.07 |
| 4 | 100,000 | 100 | 1 | 4 (default) | 186,744 | 535.80 | 12.74 | 67.56 | 10.46 | 10.51 |
| 5 | 100,000 | 1,000 | 1 | 4 (default) | 196,853 | 508.55 | 13.43 | 82.66 | 15.74 | 15.74 |
| 6 | 100,000 | 5,000 | 1 | 4 (default) | 191,344 | 523.11 | 13.06 | 114.68 | 33.65 | 33.65 |
| 7 | 100,000 | 10,000 | 1 | 4 (default) | 195,347 | 512.07 | 13.33 | 169.09 | 54.95 | 54.95 |
| 8 | 100,000 | 1,000 | 1 | 4 (default) | 200,746 | 498.22 | 13.70 | 82.14 | 14.83 | 14.83 |
| 9 | 100,000 | 1,000 | 4 | 4 (default) | 246,091 | 1,625.44 | 16.79 | 174.65 | 18.91 | 20.82 |
| 10 | 100,000 | 1,000 | 8 | 4 (default) | 244,955 | 3,267.08 | 16.72 | 187.94 | 50.27 | 51.67 |
| 11 | 100,000 | 1,000 | 16 | 4 (default) | 249,725 | 6,407.27 | 17.04 | 213.67 | 66.98 | 70.97 |
| 12 | 100,000 | 1,000 | 32 | 4 (default) | 242,142 | 13,221.20 | 16.52 | 234.14 | 194.12 | 205.00 |
| 13 | 100,000 | 1,000 | 8 | 1 | 248,694 | 3,216.82 | 16.97 | 187.23 | 35.52 | 36.34 |
| 14 | 100,000 | 1,000 | 8 | 4 | 251,749 | 3,177.81 | 17.18 | 187.97 | 36.08 | 38.34 |
| 15 | 100,000 | 1,000 | 8 | 8 | 249,771 | 3,202.94 | 17.04 | 188.28 | 33.98 | 34.64 |

Runs 1–3 are initial baselines; 4–7 compare chunk sizes; 8–12 compare concurrency; 13–15 compare libuv pool sizes. Repeated configurations are separate invocations, not duplicate rows.

## Chunk size trade-off

```mermaid
xychart-beta
    title "Mean records per second by chunk size"
    x-axis [100, 1000, 5000, 10000]
    y-axis "Records/s" 0 --> 220000
    bar [186744, 196853, 191344, 195347]
```

```mermaid
xychart-beta
    title "Peak RSS by chunk size"
    x-axis [100, 1000, 5000, 10000]
    y-axis "MiB" 0 --> 180
    bar [67.56, 82.66, 114.68, 169.09]
```

Chunk 1,000 gives the best mean throughput in this sweep. Chunk 10,000 roughly doubles peak RSS and raises the maximum iteration P99 from 15.74 to 54.95 ms without improving throughput. Keep 1,000 as the default; smaller chunks may suit latency-sensitive applications.

## Concurrent sessions

```mermaid
xychart-beta
    title "Aggregate throughput by session count"
    x-axis [1, 4, 8, 16, 32]
    y-axis "Records/s" 0 --> 270000
    bar [200746, 246091, 244955, 249725, 242142]
```

```mermaid
xychart-beta
    title "Maximum iteration P99 by session count"
    x-axis [1, 4, 8, 16, 32]
    y-axis "Milliseconds" 0 --> 210
    line [14.83, 18.91, 50.27, 66.98, 194.12]
```

Four sessions achieve about 98.5% of the highest mean throughput in this sweep. Increasing to 32 sessions reduces throughput by about 1.6%, increases peak RSS by about 34%, and raises maximum iteration P99 roughly tenfold. Four is a proposed starting point for the future orchestrator, not a universal limit.

## libuv worker pool

```mermaid
xychart-beta
    title "Eight sessions: throughput by libuv pool size"
    x-axis [1, 4, 8]
    y-axis "Records/s" 0 --> 270000
    bar [248694, 251749, 249771]
```

The difference between one and four workers is about 1.23%. Increasing to eight does not improve the mean. High event-loop utilization under concurrency suggests JS-side work or DTO conversion may be a bottleneck; profiling is required to establish causality. Do not change the consumer's pool size automatically.

## One million records

Run 2 delivered 200 chunks of 5,000 records per iteration, averaging 202,151 records/s and 4,947.13 ms. Peak sampled RSS was 165.27 MiB. This is an ingestion-only baseline, not an estimate of database import speed.

## Reproduction

From the monorepo root (PowerShell):

```powershell
pnpm --filter @tyorm/batch-csv build
pnpm --filter @tyorm/batch-csv benchmark --records 100000 --chunk 1000 --sessions 1 --iterations 3
pnpm --filter @tyorm/batch-csv benchmark --records 1000000 --chunk 5000 --sessions 1 --iterations 3
foreach ($chunk in @(100,1000,5000,10000)) { pnpm --filter @tyorm/batch-csv benchmark --records 100000 --chunk $chunk --sessions 1 --iterations 3; if ($LASTEXITCODE -ne 0) { throw "Benchmark failed" } }
foreach ($sessions in @(1,4,8,16,32)) { pnpm --filter @tyorm/batch-csv benchmark --records 100000 --chunk 1000 --sessions $sessions --iterations 3; if ($LASTEXITCODE -ne 0) { throw "Benchmark failed" } }
$previousPoolSize = $env:UV_THREADPOOL_SIZE; try { foreach ($pool in @(1,4,8)) { $env:UV_THREADPOOL_SIZE = "$pool"; pnpm --filter @tyorm/batch-csv benchmark --records 100000 --chunk 1000 --sessions 8 --iterations 3; if ($LASTEXITCODE -ne 0) { throw "Benchmark failed" } } } finally { if ($null -eq $previousPoolSize) { Remove-Item Env:UV_THREADPOOL_SIZE -ErrorAction SilentlyContinue } else { $env:UV_THREADPOOL_SIZE = $previousPoolSize } }
```

## Automated stress and regression

The planned stress suite contains seven Rust cases (six regular, one ignored heavy case) and nine TypeScript cases (seven regular, two heavy). These counts describe the suite design, not verified pass totals. The supplied benchmark transcript does not contain final Cargo, Clippy or Vitest regression summaries.

```powershell
cargo test -p tyorm-batch-csv --release --test native_stress_test
cargo test -p tyorm-batch-csv --release --test native_stress_test -- --ignored
cargo test -p tyorm-batch-csv
cargo clippy -p tyorm-batch-csv --all-targets -- -D warnings
pnpm --filter @tyorm/batch-csv test:stress
$previousStress = $env:TYORM_HEAVY_STRESS; try { $env:TYORM_HEAVY_STRESS = "1"; pnpm --filter @tyorm/batch-csv test:stress; if ($LASTEXITCODE -ne 0) { throw "Heavy stress test failed" } } finally { if ($null -eq $previousStress) { Remove-Item Env:TYORM_HEAVY_STRESS -ErrorAction SilentlyContinue } else { $env:TYORM_HEAVY_STRESS = $previousStress } }
```

## Limitations and next measurements

See [DEBT_REVIEW.md](DEBT_REVIEW.md) for the confirmed technical-debt findings
covering traceability, strict syntax, allocation limits and profiling evidence.

Three iterations provide an exploratory baseline, not statistical guarantees. Cached reads, synthetic data, garbage collection and warmup affect results. Sampled memory may miss brief peaks and does not establish leak freedom. Event-loop delay uses 10 ms resolution. No SQL, business validation or API calls are included. Future benchmarks should record hardware, commit hash, build flags, cold/warm cache conditions, long-duration memory trends and profiles of native parsing versus DTO conversion. Mermaid charts require a renderer supporting `xychart-beta`; the matrix remains readable without it.

## Lifecycle latency

Each invocation measures 20 cancellation/close cycles. The close measurement is after cancellation, not during active I/O.

| Operation | Range of run averages (ms) | Largest observed sample (ms) |
|---|---:|---:|
| cancellation | 0.050–0.070 | 0.195 |
| closeAfterCancellation | 0.011–0.018 | 0.073 |

These measurements do not bound cancellation latency during blocked I/O or worker saturation.

## Comparing CSV ingestion and batch imports

The customer import example measures memory from the start of Batch processing, after the HTTP upload, through report decoding. It takes snapshots before and after execution and samples every 100 ms during processing.

| Metric | What it measures |
| --- | --- |
| Rust live allocations | Bytes currently requested from the instrumented allocator in the Batch addon, including Rust dependencies using that allocator. Excludes allocator overhead and memory allocated directly by other native libraries. |
| JavaScript heap used | V8 heap used by the Node.js process, including allocations outside this import. |
| Process RSS | Resident memory of Node.js and its native addons combined. This is the metric reported in the CSV benchmark tables. |

The three readings describe different scopes. RSS includes overlapping memory, so the columns should not be added or subtracted to infer total Rust usage. Sampling can miss short peaks, including allocations during synchronous JSON decoding. JSON responses report bytes under `memory.start`, `memory.peakSampled`, and `memory.end`. The console displays MiB. Record the same sampling interval, runtime, input and chunk configuration when comparing imports.

The [customer import load test](../../../../examples/customer-import-postgres/README.md#resultados-de-la-prueba-de-carga) records PostgreSQL end-to-end results for the Datablist Customers dataset with two million rows, including a comparison of the full and metrics report modes.

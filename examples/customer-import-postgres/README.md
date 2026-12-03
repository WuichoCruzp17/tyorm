# Importing customers from CSV into PostgreSQL

This standalone TypeScript project exposes `POST /customers/import`. Node.js receives the file, Ferron validates and classifies its rows, and the dispatcher uses Core and the PostgreSQL driver to save customers.

| Path | Responsibility |
| --- | --- |
| `src/server.ts` | HTTP upload, temporary file handling, cancellation, and response |
| `src/customer.ts` | Entity metadata and mapping from CSV headers to entity properties |
| `src/import-customers.ts` | Batch configuration and the injected transactional dispatcher |
| `sql/001-customers.sql` | Creates the `public.customers` table |
| `fixtures/customers.csv` | Synthetic sample CSV |
| `tests/` | Mapping, Batch, HTTP, and PostgreSQL tests |

## Install the example

You need Node.js 24, pnpm 10.0.0, and a reachable PostgreSQL server. The example installs `@ferron-engine/batch@0.1.1` from npm. Build and pack Core and the PostgreSQL driver from this repository.

From the TyORM root in PowerShell, run the following commands.

```powershell
pnpm install --frozen-lockfile
pnpm --filter @tyorm-project/core build
pnpm --filter @tyorm-project/postgres build

$example = (Resolve-Path .\examples\customer-import-postgres).Path
Push-Location .\packages\core
pnpm pack --pack-destination $example
Pop-Location
Push-Location .\packages\drivers\postgres
pnpm pack --pack-destination $example
Pop-Location

Set-Location $example
npm install --no-save --no-package-lock ./tyorm-core-0.1.0.tgz ./tyorm-postgres-0.1.0.tgz
npm test
```

On macOS or Linux, use these commands instead.

```bash
pnpm install --frozen-lockfile
pnpm --filter @tyorm-project/core build
pnpm --filter @tyorm-project/postgres build

example_dir="$PWD/examples/customer-import-postgres"
for pkg in packages/core packages/drivers/postgres; do
  (cd "$pkg" && pnpm pack --pack-destination "$example_dir") || exit 1
done
cd "$example_dir"
npm install --no-save --no-package-lock ./tyorm-core-0.1.0.tgz ./tyorm-postgres-0.1.0.tgz
npm test
```

## Set up PostgreSQL and run the example

Create a database for the example and apply `sql/001-customers.sql` once using your migration role. From the example directory, run:

```bash
psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -U usuario_migraciones -d customers_demo -f sql/001-customers.sql
```

Configure an application role with permission to connect to the database, use the `public` schema, and run `SELECT`, `INSERT`, and `UPDATE` on `public.customers`. Set `PGDATABASE`, `PGUSER`, and `PGPASSWORD` in your environment. `PGHOST` and `PGPORT` default to `127.0.0.1` and `5432`. The HTTP server listens on `127.0.0.1:3000` by default. Set `PORT` to use a different port.

```bash
npm run build
npm start
```

From another terminal, send the file contents as the request body.

```bash
curl -sS -X POST http://127.0.0.1:3000/customers/import \
  -H 'Content-Type: text/csv' \
  --data-binary @fixtures/customers.csv
```

The local server demonstrates the full import flow. When integrating it into your API, keep `importCustomers` and its dispatcher and use your application's authentication, authorization, and upload middleware.

## Import contract

- `Customer Id` is a text key. An existing ID updates the customer. If the same ID appears more than once, the last successfully processed value is saved.
- `Index` must be a PostgreSQL integer. `First Name` and `Last Name` are required. Empty optional fields are saved as `NULL`. `Subscription Date` uses `YYYY-MM-DD`, and PostgreSQL validates the calendar date.
- The server accepts one active import and a file size of up to 400 MiB by default. Set `MAX_UPLOAD_BYTES` in bytes before starting the server to adjust the limit. The server removes the temporary file when the import finishes.
- Each batch of up to 100 records uses a transaction and `Repository.saveMany` to execute a parameterized upsert. Repeated IDs inside a batch are written in separate statements within the same transaction to preserve order. A write failure rolls back that batch and stops dispatching new work. Previously committed batches remain saved.
- The default response is a text summary with status, a failure reason when applicable, and statistics. Send `Accept: application/json` for metrics and up to 100 row diagnostics with line numbers and codes. HTTP 200 can include rejected rows. A write failure returns HTTP 500.

Run `npm test` for the local tests. To enable the PostgreSQL integration test, set `CUSTOMER_IMPORT_TEST_DATABASE=customer_import_test` and `CUSTOMER_IMPORT_TEST_PORT`. Use `CUSTOMER_IMPORT_TEST_USER` and `CUSTOMER_IMPORT_TEST_PASSWORD` for the test role. Use a disposable database on `127.0.0.1`, apply the migration, and start with an empty table.

## Load test results

The test used Datablist's **Customers CSV with 2,000,000 rows**. The extracted file was **349,423,206 bytes (333.24 MiB)** and contained 12 columns. To reproduce the load, download the two-million-row variant and save it as `customers-2000000.csv`. The automated tests use the small CSV in `fixtures/`. [Datablist sample CSV files](https://www.datablist.com/learn/csv/download-sample-csv-files#customers)

The December 2, 2026 manual runs before the Ferron migration used `curl.exe` on Windows to send the CSV to the local server backed by PostgreSQL. The importer processed one batch of up to 100 rows at a time. All three runs finished with `COMPLETED`, **2,000,000 rows read and saved**, and **20,000 successful batches**. There were zero rejected, unknown, or undispatched rows.

| Configuration | Approximate time | Approximate rows/s | Sampled peak RSS |
| --- | ---: | ---: | ---: |
| `save` per row with the full report | 13 min | 2,560 | — |
| `saveMany` per batch with the full report | 4 min | 8,330 | 4,754.95 MiB |
| `saveMany` per batch with `metrics` mode | 3 min 20 s | 10,000 | 185.96 MiB |

Batch writes reduced the observed time from 13 to 4 minutes. With batch writes still enabled, switching to `metrics` reduced sampled peak RSS by **96.1%** and the observed time by about 40 seconds. These times are console estimates from individual runs. Timing for HTTP upload, Batch, and PostgreSQL was unavailable separately for these runs.

| Measurement | `full` with `saveMany` | `metrics` with `saveMany` |
| --- | ---: | ---: |
| Rust, start / peak / end | 0.01 / 4,018.67 / 0.01 MiB | 0.01 / 0.69 / 0.01 MiB |
| JavaScript heap, start / peak / end | 7.80 / 1,606.03 / 1,606.03 MiB | 9.42 / 67.81 / 21.58 MiB |
| Process RSS, start / peak / end | 72.47 / 4,754.95 / 1,902.29 MiB | 82.00 / 185.96 / 184.69 MiB |

To run the same request in PowerShell, use the following command from the directory where you saved the CSV.

```powershell
curl.exe --show-error --include -H "Content-Type: text/csv" --data-binary "@customers-2000000.csv" "http://127.0.0.1:3000/customers/import"
```

### Verified tests

- **Batch writes.** The targeted runs passed 314 Core tests, 125 PostgreSQL driver tests, and 6 example tests. An isolated PostgreSQL integration verified inserts, updates with repeated keys, and batch rollback on an invalid date.
- **Metrics mode.** Seven Rust tests, 18 Batch TypeScript tests, and 3 example HTTP tests passed. They verified complete counters across a mix of successful, rejected, and failed rows, as well as the diagnostic collection limits.

### Validation after migrating to Ferron

A clean Windows x64 installation used the Ferron, Core, and PostgreSQL tarballs. All seven tests passed, including PostgreSQL integration for inserts, updates, repeated keys, and rollback.

A temporary PostgreSQL 17 instance received **20,000 synthetic rows** over HTTP. The response reported `COMPLETED`, **200 successful batches**, zero rejected rows, and zero failed batches. The client took **1.684 s** to receive and decode the response. Sampled peaks were **0.31 MiB** for Rust allocations, **28.87 MiB** for the JavaScript heap, and **99.75 MiB** for process RSS.

The subsequent **Datablist Customers** load returned HTTP 200 and `COMPLETED`. It read and saved **2,000,000 rows** in **20,000 batches**, with zero rejected, unknown, or undispatched rows and zero failed batches. Both configurations below use `saveMany` and `reportMode: 'metrics'`.

| Measurement (MiB, start / sampled peak / end) | Batch in TyORM | Ferron |
| --- | ---: | ---: |
| Live Rust allocations | 0.01 / 0.69 / 0.01 | 0.01 / 0.65 / 0.01 |
| JavaScript heap | 9.42 / 67.81 / 21.58 | 8.97 / 66.82 / 22.95 |
| Process RSS | 82.00 / 185.96 / 184.69 | 76.64 / 184.93 / 182.51 |

The first Ferron run reached **184.93 MiB** of sampled peak RSS. Its duration was unrecorded.

A second Ferron run took about **3 min 16 s** (**10,204 rows/s**). It saved the same **2,000,000 rows in 20,000 successful batches**, with zero rejections or failures.

| Measurement (MiB, start / sampled peak / end) | Second Ferron run |
| --- | ---: |
| Live Rust allocations | 0.01 / 0.65 / 0.01 |
| JavaScript heap | 8.98 / 67.25 / 33.59 |
| Process RSS | 177.01 / 201.29 / 196.29 |

The estimated time was four seconds lower than the **3 min 20 s** observed before migration. This was a difference between individual manual runs. The second Ferron run started at **177.01 MiB** of RSS, compared with **76.64 MiB** for the first run. Those starting values provide context for the recorded peaks.

### Load test with Ferron installed from npm

On December 3, 2026, the example with `@ferron-engine/batch@0.1.1` installed from npm saved **2,000,000 rows in 20,000 batches**, with zero rejections or failures. This run had no duration measurement.

| Measurement (MiB, start / sampled peak / end) | Ferron 0.1.1 from npm |
| --- | ---: |
| Live Rust allocations | 0.01 / 0.68 / 0.01 |
| JavaScript heap | 8.08 / 68.12 / 17.28 |
| Process RSS | 60.53 / 182.06 / 177.80 |

On a second run with the same published version, the server recorded **0.595 s** for upload, **197.644 s** for processing, and **198.263 s** total (**3 min 18.263 s**). It saved **2,000,000 rows in 20,000 batches**, with zero rejections or failures, at about **10,090 rows/s**. Processing includes Ferron and PostgreSQL. The total covers the time from the start of the server request handler until the server is ready to respond.

| Measurement (MiB, start / sampled peak / end) | Ferron 0.1.1 with timing |
| --- | ---: |
| Live Rust allocations | 0.01 / 0.68 / 0.01 |
| JavaScript heap | 8.03 / 71.78 / 23.53 |
| Process RSS | 61.64 / 194.11 / 190.98 |

## Report modes

The example sets `reportMode: 'metrics'` in `src/import-customers.ts`. Set it to `'full'` to compare the modes with the same CSV. Both use the same counters, dispatch rules, and transactions.

| Option | Benefit | Trade-off |
| --- | --- | --- |
| `full` (Batch default) | Retains every row and batch outcome for auditing, as well as successful API responses. | The history grows with the number of records and is materialized in Rust and JavaScript. Large imports can require several GiB. |
| `metrics` (example default) | Keeps complete counts and up to 100 diagnostics per collection (`items`, `chunks`, and `errors`). | Omits successful row and batch outcomes and successful API responses. Incidents beyond the sample still contribute to the corresponding counters. |

## Interpreting the metrics

| Metric | Benefit | Limitation |
| --- | --- | --- |
| **Live Rust allocations** | Tracks memory managed by the Batch addon's allocator and helps verify whether the session releases it when closed. | Excludes allocator overhead and direct allocations by other native libraries. |
| **JavaScript heap used** | Helps detect retained objects, such as a per-row report decoded into V8 objects. | Excludes native memory and some of Node.js's external memory. It varies with garbage collection. |
| **Process RSS** | Shows resident memory usage for the Node.js process and its native modules. | Covers the entire process and can remain elevated after allocations are released. |
| **Rows and batches** | Shows the amount of work, its known outcomes, and dispatch failures. | A saved row can be an insert or an update. Aggregate counts alone cannot identify failed rows. |
| **Approximate time and rows/s** | Helps compare end-to-end runs with the same data volume. | Manual timings cover multiple stages and cannot attribute differences to a particular stage. |

The server measures memory at the start and end of Batch processing and samples it every 100 ms in between. The measurement starts after the upload and ends when TypeScript receives the report. The console uses MiB. JSON responses report bytes in `memory.start`, `memory.peakSampled`, and `memory.end`. Rust, V8, and RSS figures overlap, and sampling can miss brief peaks.

### Import timing

The summary shows upload, processing, and total time in seconds. The JSON response includes the same measurements in milliseconds under `timing`. `uploadMs` covers receiving the CSV and writing the temporary file. `processingMs` covers Ferron and PostgreSQL through report generation. `totalMs` starts when the server receives the request and ends when it is ready to respond, including temporary file cleanup. The total excludes the client's response download.

# Technical debt review

Review date: 2026-11-30

## Scope

This review covers the deferred profiling and hardening items identified after
phase 12:

- hardware and benchmark reproducibility;
- statistical limits of short benchmark runs;
- function-level and long-duration memory profiling;
- source-line traceability;
- strict malformed-record syntax;
- hard pre-allocation and memory limits.

No batch orchestration or database behavior is included.

## Confirmed findings

### Hardware reproducibility

Historical benchmark output did not record CPU, RAM or commit metadata. The
benchmark now records:

- commit;
- CPU model;
- logical processor count;
- visible memory;
- Node.js version;
- platform;
- architecture;
- libuv pool configuration.

The fresh 100k run used an AMD Ryzen 5 2600. Its hardware therefore does not
match the historical environment. The million-row result remained close to the
historical baseline, but the 100k result was lower; neither comparison alone
establishes a regression or improvement.

### Iteration significance

Three measured iterations are not enough to establish statistical significance.
They remain an exploratory baseline. Repeated runs across a clean process,
multiple cache states and representative hardware are required before changing
defaults or reporting gains.

### Function profiling

No function-level CPU or heap profiling was run during this review. The existing
evidence identifies 80–82% event-loop utilization and suggests possible JS/NAPI
conversion work, but it does not prove a hotspot. No optimization is justified
by utilization alone.

### Traceability

The manual line counter now handles:

- LF line endings;
- CRLF line endings;
- isolated CR inside a multiline field;
- embedded CR in a multiline field without duplicating CRLF.

Two remaining cases were confirmed:

- blank physical lines are tracked by the strict syntax reader and covered by
  a reader regression test;
- the byte offset is a decoded-stream offset, not an original encoded-file
  offset.

The csv crate's `Position::line()` was evaluated and does not provide a reliable
physical-line replacement for the existing fixture semantics, so it was not
adopted.

### Strict syntax

The strict syntax reader now rejects unclosed quotes, quotes in unquoted fields
and characters after a closing quote. It preserves doubled quotes and configured
escape characters.

The strict syntax reader preserves streaming pull behavior and tests doubled
quotes and configured escape characters. It remains a structural validator:
business classification and entity mapping are not performed.

The deferred strict-syntax work is reduced to parser edge coverage and
compatibility review, including malformed quote boundaries across unusual
terminators and partial reads.

### Memory limits

The implementation validates field, record and chunk limits, but allocation
order means an oversized field or record can reach `csv::StringRecord`,
`Vec<String>` or UTF-8 strings before validation:

- `CsvRecordValidator` reports field and record anomalies after parsing;
- `CsvChunkBuilder` limits normalized payloads, not heap or NAPI overhead;
- `CsvChunkBuilder` rejects individual records that exceed `max_chunk_bytes`;
- the native DTO arrays and JavaScript conversions add separate memory.

Phase 12.3 did not convert existing field/record limits into pre-allocation
rejections because that would break the public anomaly and `FailFast`
contracts. The limits remain validation limits after `csv::StringRecord`
allocation.

Long-duration lifecycle stress reached 1,000 open-close cycles in heavy
TypeScript stress and 1,000 native close cycles in Rust. It did not establish
heap allocation trends or process leak freedom. Function-level CPU and heap
profiling remained outside the available evidence.

## Stress evidence

- regular TypeScript stress: passed;
- heavy TypeScript stress: passed;
- Rust million-row ignored stress: passed;
- resource and disposal regressions: passed;
- no leak trend or function profile was established.

## Deferred work order

1. Replace manual line counters with deterministic raw-record offsets or a
   source-position scanner.
2. Add strict syntax validation with a parser implementation that preserves
   streaming pull behavior.
3. Expand byte counters to partial UTF-8 encodings and exact physical source
   bytes if encoding-preserving offsets become a public guarantee.
4. Add repeated long-duration memory measurements and function-level CPU/heap
   profiles.
5. Only then adjust chunk defaults or concurrency defaults.

## Residual risk

The CSV adapter remains suitable for current ingestion and test workloads, but
the deferred items are public-contract hardening requirements rather than
proven correctness in every malformed or hostile input case.

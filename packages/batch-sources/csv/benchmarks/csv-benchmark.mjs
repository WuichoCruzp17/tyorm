
import {
    createWriteStream,
} from 'node:fs';

import {
    mkdtemp,
    rm,
    stat,
} from 'node:fs/promises';

import {
    cpus,
    totalmem,
    tmpdir,
} from 'node:os';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { Readable } from 'node:stream';

import {
    pipeline,
} from 'node:stream/promises';

import {
    performance,
    monitorEventLoopDelay,
} from 'node:perf_hooks';

import {
    setTimeout as delay,
} from 'node:timers/promises';

import {
    parseArgs,
} from 'node:util';

import {
    NativeCsvSession,
} from '../index.js';

// ============================================================
// Configuration
// ============================================================

const { values } = parseArgs({
    options: {
        records: {
            type: 'string',
            default: '100000',
        },
        chunk: {
            type: 'string',
            default: '1000',
        },
        sessions: {
            type: 'string',
            default: '1',
        },
        iterations: {
            type: 'string',
            default: '3',
        },
        warmup: {
            type: 'string',
            default: '1',
        },
    },
    strict: true,
});

function parseInteger(
    name,
    value,
    minimum = 1,
) {
    const result = Number(value);

    if (
        !Number.isSafeInteger(result)
        || result < minimum
    ) {
        throw new RangeError(
            `${name} must be an integer >= ${minimum}`,
        );
    }

    return result;
}

const config = {
    records: parseInteger(
        'records',
        values.records,
    ),
    chunkSize: parseInteger(
        'chunk',
        values.chunk,
    ),
    sessions: parseInteger(
        'sessions',
        values.sessions,
    ),
    iterations: parseInteger(
        'iterations',
        values.iterations,
    ),
    warmup: parseInteger(
        'warmup',
        values.warmup,
        0,
    ),
};

if (config.chunkSize > 0xffffffff) {
    throw new RangeError(
        'chunk exceeds native u32 limit',
    );
}

if (
    !Number.isSafeInteger(
        config.records * config.sessions,
    )
) {
    throw new RangeError(
        'Total record count exceeds safe integer limit',
    );
}

const MIB = 1024 * 1024;

function getBenchmarkEnvironment() {
    const processor = cpus()[0];
    let commit = 'unknown';

    try {
        commit = execFileSync(
            'git',
            ['rev-parse', '--short=12', 'HEAD'],
            {
                cwd: process.cwd(),
                encoding: 'utf8',
            },
        ).trim();
    } catch {
        commit = 'unavailable';
    }

    return {
        commit,
        cpu:
            processor?.model
            ?? 'unknown',
        logicalProcessors:
            cpus().length,
        memoryMiB:
            Number(
                (totalmem() / MIB).toFixed(2),
            ),
        nodeVersion: process.version,
        platform: process.platform,
        architecture: process.arch,
    };
}

// ============================================================
// Fixture generation
// ============================================================

function* generateRows(records) {
    yield 'id,code,name,email,status,amount\n';

    for (
        let index = 1;
        index <= records;
        index++
    ) {
        yield (
            `${index},USER-${index},` +
            `Customer ${index},` +
            `customer${index}@example.com,` +
            'ACTIVE,100.00\n'
        );
    }
}

async function createFixture(path) {
    await pipeline(
        Readable.from(
            generateRows(config.records),
            {
                objectMode: false,
            },
        ),
        createWriteStream(path, {
            encoding: 'utf8',
        }),
    );

    return (await stat(path)).size;
}

// ============================================================
// Memory monitoring
// ============================================================

function createMemoryMonitor() {
    const initial = process.memoryUsage();

    let peakRss = initial.rss;

    let peakHeap = initial.heapUsed;

    let peakExternal = initial.external;

    function sample() {
        const current = process.memoryUsage();

        peakRss = Math.max(
            peakRss,
            current.rss,
        );

        peakHeap = Math.max(
            peakHeap,
            current.heapUsed,
        );

        peakExternal = Math.max(
            peakExternal,
            current.external,
        );
    }

    const interval = setInterval(sample, 20);

    return {
        sample,

        stop() {
            clearInterval(interval);

            sample();

            const final = process.memoryUsage();

            return {
                initialRssMiB:
                    initial.rss / MIB,

                finalRssMiB:
                    final.rss / MIB,

                peakRssMiB:
                    peakRss / MIB,

                peakRssGrowthMiB:
                    (peakRss - initial.rss) / MIB,

                peakHeapMiB:
                    peakHeap / MIB,

                peakExternalMiB:
                    peakExternal / MIB,
            };
        },
    };
}

// ============================================================
// Session consumption
// ============================================================

async function consumeSession(path) {
    const session = await NativeCsvSession.open(
        path,
        {
            chunkSize: config.chunkSize,
        },
    );

    let records = 0;

    let chunks = 0;

    try {
        while (true) {
            const chunk =
                await session.nextChunk();

            if (chunk == null) {
                break;
            }

            records += chunk.records.length;

            chunks++;
        }

        if (records !== config.records) {
            throw new Error(
                `Expected ${config.records} records, ` +
                `received ${records}`,
            );
        }

        const statistics =
            await session.statistics();

        if (
            BigInt(statistics.recordsDelivered)
            !== BigInt(records)
        ) {
            throw new Error(
                'Inconsistent delivery statistics',
            );
        }

        return {
            records,
            chunks,
        };
    } finally {
        await session.close();
    }
}

// ============================================================
// Benchmark execution
// ============================================================

async function runBenchmark(
    path,
    fileBytes,
) {
    const histogram = monitorEventLoopDelay({
        resolution: 10,
    });

    histogram.enable();

    await delay(30);

    histogram.reset();

    const memory = createMemoryMonitor();

    const utilizationBefore =
        performance.eventLoopUtilization();

    const startedAt = performance.now();

    let results;

    let duration;

    let memoryResult;

    let utilization;

    try {
        const settled = await Promise.allSettled(
            Array.from(
                { length: config.sessions },
                () => consumeSession(path),
            ),
        );

        duration = performance.now() - startedAt;

        utilization =
            performance.eventLoopUtilization(
                utilizationBefore,
            );

        results = settled.map(result => {
            if (result.status === 'rejected') {
                throw result.reason;
            }

            return result.value;
        });
    } finally {
        memoryResult = memory.stop();

        histogram.disable();
    }

    const totalRecords = results.reduce(
        (total, result) =>
            total + result.records,
        0,
    );

    const totalChunks = results.reduce(
        (total, result) =>
            total + result.chunks,
        0,
    );

    const seconds = duration / 1_000;

    const processedMiB =
        fileBytes * config.sessions / MIB;

    const hasDelaySamples =
        histogram.count > 0;

    return {
        durationMs: duration,

        records: totalRecords,

        chunks: totalChunks,

        recordsPerSecond:
            totalRecords / seconds,

        throughputMiB:
            processedMiB / seconds,

        ...memoryResult,

        eventLoopMeanMs:
            hasDelaySamples
                ? histogram.mean / 1e6
                : null,

        eventLoopP99Ms:
            hasDelaySamples
                ? histogram.percentile(99) / 1e6
                : null,

        eventLoopMaxMs:
            hasDelaySamples
                ? histogram.max / 1e6
                : null,

        eventLoopUtilization:
            utilization.utilization,
    };
}

// ============================================================
// Lifecycle benchmark
// ============================================================

async function measureLifecycle(path) {
    const cancellationTimes = [];

    const closeTimes = [];

    for (let index = 0; index < 20; index++) {
        const session =
            await NativeCsvSession.open(
                path,
                {
                    chunkSize: config.chunkSize,
                },
            );

        try {
            const startedAt = performance.now();

            const reading = session.nextChunk();

            const cancelling = session.cancel();

            const measuredCancellation =
                cancelling.then(() => {
                    return performance.now()
                        - startedAt;
                });

            const [readResult, cancelResult] =
                await Promise.allSettled([
                    reading,
                    measuredCancellation,
                ]);

            if (cancelResult.status === 'rejected') {
                throw cancelResult.reason;
            }

            if (readResult.status === 'rejected') {
                const message =
                    readResult.reason?.message;

                const prefix = 'TYORM_CSV_ERROR:';

                if (
                    typeof message !== 'string'
                    || !message.startsWith(prefix)
                ) {
                    throw readResult.reason;
                }

                const payload = JSON.parse(
                    message.slice(prefix.length),
                );

                if (payload.code !== 'CSV_CANCELLED') {
                    throw readResult.reason;
                }
            }

            cancellationTimes.push(
                cancelResult.value,
            );
        } finally {
            const closeStartedAt =
                performance.now();

            await session.close();

            closeTimes.push(
                performance.now() - closeStartedAt,
            );
        }
    }

    return {
        cancellation: summarize(cancellationTimes),

        closeAfterCancellation: summarize(closeTimes),
    };
}

// ============================================================
// Statistics
// ============================================================

function summarize(values) {
    const sorted = [...values].sort(
        (first, second) => first - second,
    );

    const average = sorted.reduce(
        (total, value) => total + value,
        0,
    ) / sorted.length;

    function percentile(value) {
        const index = Math.max(
            0,
            Math.ceil(
                value / 100 * sorted.length,
            ) - 1,
        );

        return sorted[index];
    }

    return {
        min: sorted[0],

        average,

        p50: percentile(50),

        p95: percentile(95),

        max: sorted.at(-1),
    };
}

function roundResult(result) {
    return Object.fromEntries(
        Object.entries(result).map(
            ([key, value]) => [
                key,
                typeof value === 'number'
                    ? Number(value.toFixed(3))
                    : value,
            ],
        ),
    );
}

// ============================================================
// Main
// ============================================================

async function main() {
    const directory = await mkdtemp(
        join(tmpdir(), 'tyorm-csv-benchmark-'),
    );

    try {
        const path = join(
            directory,
            'benchmark.csv',
        );

        const fileBytes =
            await createFixture(path);

        console.log('\nTyORM Batch CSV Benchmark\n');

        console.table({
            ...config,

            fileSizeMiB:
                (fileBytes / MIB).toFixed(2),

            ...getBenchmarkEnvironment(),

            threadPoolSize:
                process.env.UV_THREADPOOL_SIZE
                ?? '4 (default)',
        });

        for (
            let index = 0;
            index < config.warmup;
            index++
        ) {
            console.log(
                `Warmup ${index + 1}`,
            );

            await runBenchmark(
                path,
                fileBytes,
            );
        }

        const results = [];

        for (
            let index = 0;
            index < config.iterations;
            index++
        ) {
            console.log(
                `Iteration ${index + 1}`,
            );

            results.push(
                await runBenchmark(
                    path,
                    fileBytes,
                ),
            );
        }

        console.log('\nBenchmark results\n');

        console.table(
            results.map(roundResult),
        );

        console.log('\nThroughput summary\n');

        console.table({
            recordsPerSecond: roundResult(
                summarize(
                    results.map(
                        result =>
                            result.recordsPerSecond,
                    ),
                ),
            ),

            throughputMiB: roundResult(
                summarize(
                    results.map(
                        result =>
                            result.throughputMiB,
                    ),
                ),
            ),

            durationMs: roundResult(
                summarize(
                    results.map(
                        result =>
                            result.durationMs,
                    ),
                ),
            ),
        });

        const lifecycle =
            await measureLifecycle(path);

        console.log('\nLifecycle latency (ms)\n');

        console.table({
            cancellation: roundResult(
                lifecycle.cancellation,
            ),

            closeAfterCancellation: roundResult(
                lifecycle.closeAfterCancellation,
            ),
        });
    } finally {
        await rm(directory, {
            recursive: true,
            force: true,
        });
    }
}

main().catch(error => {
    console.error(error);

    process.exitCode = 1;
});

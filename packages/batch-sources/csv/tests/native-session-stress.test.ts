
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it,
} from 'vitest';

import {
    mkdtemp,
    rm,
} from 'node:fs/promises';

import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    monitorEventLoopDelay,
    performance,
} from 'node:perf_hooks';

import {
    setTimeout as delay,
} from 'node:timers/promises';

import {
    NativeCsvSession,
} from '../index.js';

import {
    createStressFixture,
    type StressFixture,
} from './helpers/stress-fixture';

// ============================================================
// Configuration
// ============================================================

const HEAVY_STRESS =
    process.env.TYORM_HEAVY_STRESS === '1';

const TEST_TIMEOUT = 120_000;

const ERROR_PREFIX = 'TYORM_CSV_ERROR:';

// ============================================================
// Helpers
// ============================================================

function getErrorCode(error: unknown): string {
    expect(error).toBeInstanceOf(Error);

    const message = (error as Error).message;

    expect(
        message.startsWith(ERROR_PREFIX),
    ).toBe(true);

    const payload = JSON.parse(
        message.slice(ERROR_PREFIX.length),
    ) as {
        version: number;
        code: string;
    };

    expect(payload.version).toBe(1);

    return payload.code;
}

async function consumeSession(
    session: NativeCsvSession,
): Promise<number> {
    let delivered = 0;

    let expectedChunk = 1n;

    while (true) {
        const chunk = await session.nextChunk();

        if (chunk == null) {
            break;
        }

        expect(
            BigInt(chunk.chunkNumber),
        ).toBe(expectedChunk++);

        for (const record of chunk.records) {
            delivered++;

            if (
                record.values[0] !== String(delivered)
                || record.position.recordNumber
                    !== String(delivered)
            ) {
                throw new Error(
                    `Invalid record order at ${delivered}`,
                );
            }
        }
    }

    return delivered;
}

// ============================================================
// Stress tests
// ============================================================

describe('NativeCsvSession stress', () => {
    let directory: string;

    let fixture: StressFixture;

    beforeAll(async () => {
        directory = await mkdtemp(
            join(tmpdir(), 'tyorm-csv-stress-'),
        );

        fixture = await createStressFixture(
            join(directory, 'customers.csv'),
            {
                records: 100_000,
            },
        );
    }, TEST_TIMEOUT);

    afterAll(async () => {
        if (directory !== undefined) {
            await rm(directory, {
                recursive: true,
                force: true,
            });
        }
    });

    // ========================================================
    // Large files
    // ========================================================

    it('should process 100,000 records', async () => {
        const session = await NativeCsvSession.open(
            fixture.path,
            {
                chunkSize: 1_000,
            },
        );

        try {
            const delivered =
                await consumeSession(session);

            expect(delivered).toBe(100_000);

            const statistics =
                await session.statistics();

            expect(statistics.recordsDelivered)
                .toBe('100000');

            expect(statistics.validRecords)
                .toBe('100000');

            expect(statistics.invalidRecords)
                .toBe('0');

            expect(statistics.undeliveredRecords)
                .toBe('0');

            expect(await session.state())
                .toBe('Completed');
        } finally {
            await session.close();
        }
    }, TEST_TIMEOUT);

    it.skipIf(!HEAVY_STRESS)(
        'should process 1,000,000 records',
        async () => {
            const largeFixture =
                await createStressFixture(
                    join(directory, 'million.csv'),
                    {
                        records: 1_000_000,
                    },
                );

            const session =
                await NativeCsvSession.open(
                    largeFixture.path,
                    {
                        chunkSize: 5_000,
                    },
                );

            try {
                expect(
                    await consumeSession(session),
                ).toBe(1_000_000);

                const statistics =
                    await session.statistics();

                expect(statistics.recordsDelivered)
                    .toBe('1000000');

                expect(statistics.chunksDelivered)
                    .toBe('200');

                expect(statistics.undeliveredRecords)
                    .toBe('0');
            } finally {
                await session.close();
            }
        },
        TEST_TIMEOUT,
    );

    // ========================================================
    // Invalid records
    // ========================================================

    it('should preserve anomaly statistics under load', async () => {
        const invalidFixture =
            await createStressFixture(
                join(directory, 'invalid.csv'),
                {
                    records: 100_000,
                    invalidEvery: 100,
                },
            );

        const session = await NativeCsvSession.open(
            invalidFixture.path,
            {
                chunkSize: 1_000,
                errorPolicy: 'ContinueOnError',
            },
        );

        try {
            let delivered = 0;

            while (true) {
                const chunk =
                    await session.nextChunk();

                if (chunk == null) {
                    break;
                }

                delivered += chunk.records.length;
            }

            expect(delivered).toBe(100_000);

            const statistics =
                await session.statistics();

            expect(statistics.validRecords)
                .toBe('99000');

            expect(statistics.invalidRecords)
                .toBe('1000');

            expect(statistics.fatalCount)
                .toBe('0');
        } finally {
            await session.close();
        }
    }, TEST_TIMEOUT);

    // ========================================================
    // Concurrent sessions
    // ========================================================

    it.each([4, 8])(
        'should process %i concurrent sessions',
        async (sessionCount) => {
            const results = await Promise.allSettled(
                Array.from(
                    { length: sessionCount },
                    async () => {
                        const session =
                            await NativeCsvSession.open(
                                fixture.path,
                                {
                                    chunkSize: 1_000,
                                },
                            );

                        try {
                            return await consumeSession(
                                session,
                            );
                        } finally {
                            await session.close();
                        }
                    },
                ),
            );

            for (const result of results) {
                if (result.status === 'rejected') {
                    throw result.reason;
                }

                expect(result.value).toBe(100_000);
            }
        },
        TEST_TIMEOUT,
    );

    it.skipIf(!HEAVY_STRESS)(
        'should process 32 concurrent sessions',
        async () => {
            const results = await Promise.allSettled(
                Array.from(
                    { length: 32 },
                    async () => {
                        const session =
                            await NativeCsvSession.open(
                                fixture.path,
                                {
                                    chunkSize: 1_000,
                                },
                            );

                        try {
                            return await consumeSession(
                                session,
                            );
                        } finally {
                            await session.close();
                        }
                    },
                ),
            );

            for (const result of results) {
                if (result.status === 'rejected') {
                    throw result.reason;
                }

                expect(result.value).toBe(100_000);
            }
        },
        TEST_TIMEOUT,
    );

    // ========================================================
    // Lifecycle
    // ========================================================

    it('should complete repeated open-close cycles', async () => {
        const cycles = HEAVY_STRESS ? 1_000 : 100;

        for (let index = 0; index < cycles; index++) {
            const session =
                await NativeCsvSession.open(
                    fixture.path,
                    {
                        chunkSize: 10,
                    },
                );

            try {
                await session.nextChunk();
            } finally {
                await session.close();
            }

            expect(await session.state())
                .toBe('Closed');

            expect(session.isBusy()).toBe(false);
        }
    }, TEST_TIMEOUT);

    it('should handle repeated cancellation races', async () => {
        for (let index = 0; index < 100; index++) {
            const session =
                await NativeCsvSession.open(
                    fixture.path,
                    {
                        chunkSize: 1_000,
                    },
                );

            try {
                const [reading, cancelling] =
                    await Promise.allSettled([
                        session.nextChunk(),
                        session.cancel(),
                    ] as const);

                expect(cancelling.status)
                    .toBe('fulfilled');

                if (reading.status === 'rejected') {
                    expect(
                        getErrorCode(reading.reason),
                    ).toBe('CSV_CANCELLED');
                }

                expect(await session.state())
                    .toBe('Cancelled');

                expect(session.isBusy())
                    .toBe(false);
            } finally {
                await session.close();
            }
        }
    }, TEST_TIMEOUT);

    // ========================================================
    // Event loop
    // ========================================================

    it('should allow event loop progress during processing', async () => {
        const session =
            await NativeCsvSession.open(
                fixture.path,
                {
                    chunkSize: 1_000,
                },
            );

        const histogram = monitorEventLoopDelay({
            resolution: 10,
        });

        let ticks = 0;

        let interval:
            ReturnType<typeof setInterval>
            | undefined;

        try {
            histogram.enable();

            await delay(30);

            const utilizationBefore =
                performance.eventLoopUtilization();

            const startedAt = performance.now();

            interval = setInterval(() => {
                ticks++;
            }, 5);

            const delivered =
                await consumeSession(session);

            const duration =
                performance.now() - startedAt;

            const utilization =
                performance.eventLoopUtilization(
                    utilizationBefore,
                );

            clearInterval(interval);

            interval = undefined;

            histogram.disable();

            expect(delivered).toBe(100_000);

            // Avoid failing when a very fast execution
            // completes before the timer can run.
            if (duration >= 50) {
                expect(ticks).toBeGreaterThan(0);
            }

            console.table({
                records: delivered,
                durationMs: duration.toFixed(2),
                timerTicks: ticks,
                eventLoopP99Ms:
                    (histogram.percentile(99) / 1e6)
                        .toFixed(2),
                eventLoopMaxMs:
                    (histogram.max / 1e6)
                        .toFixed(2),
                eventLoopUtilization:
                    utilization.utilization.toFixed(4),
            });
        } finally {
            if (interval !== undefined) {
                clearInterval(interval);
            }

            histogram.disable();

            await session.close();
        }
    }, TEST_TIMEOUT);
});

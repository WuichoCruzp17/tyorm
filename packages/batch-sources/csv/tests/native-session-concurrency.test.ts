
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
} from 'vitest';

import {
    mkdtemp,
    rm,
    writeFile,
} from 'node:fs/promises';

import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    NativeCsvSession,
    type NativeCsvReaderOptions,
} from '../index.js';

// ============================================================
// Configuration
// ============================================================

const RACE_ITERATIONS = 20;

const ERROR_PREFIX = 'TYORM_CSV_ERROR:';

// ============================================================
// Native error protocol
// ============================================================

interface NativeErrorPayload {
    readonly version: number;
    readonly code: string;
    readonly message: string;
    readonly details: Record<string, unknown>;
}

function parseNativeError(
    error: unknown,
): NativeErrorPayload {
    expect(error).toBeInstanceOf(Error);

    const message = (error as Error).message;

    expect(
        message.startsWith(ERROR_PREFIX),
    ).toBe(true);

    const payload = JSON.parse(
        message.slice(ERROR_PREFIX.length),
    ) as NativeErrorPayload;

    expect(payload.version).toBe(1);

    expect(typeof payload.code).toBe('string');

    return payload;
}

async function captureNativeError(
    operation: () => unknown | Promise<unknown>,
): Promise<NativeErrorPayload> {
    try {
        await operation();
    } catch (error) {
        return parseNativeError(error);
    }

    throw new Error(
        'Expected native operation to fail',
    );
}

// ============================================================
// Fixtures
// ============================================================

function createCsv(records: number): string {
    const rows = ['id,name'];

    for (let index = 1; index <= records; index++) {
        rows.push(`${index},User${index}`);
    }

    return rows.join('\n') + '\n';
}

describe('NativeCsvSession concurrency', () => {
    let directory: string;

    let fixtureCounter: number;

    let sessions: NativeCsvSession[];

    beforeEach(async () => {
        directory = await mkdtemp(
            join(tmpdir(), 'tyorm-csv-concurrency-'),
        );

        fixtureCounter = 0;

        sessions = [];
    });

    afterEach(async () => {
        try {
            await Promise.all(
                sessions.map(
                    session => session.close(),
                ),
            );
        } finally {
            await rm(directory, {
                recursive: true,
                force: true,
            });
        }
    });

    async function openSession(
        records = 100,
        options?: NativeCsvReaderOptions,
    ): Promise<NativeCsvSession> {
        return openContent(
            createCsv(records),
            options,
        );
    }

    async function openContent(
        content: string,
        options?: NativeCsvReaderOptions,
    ): Promise<NativeCsvSession> {
        const path = join(
            directory,
            `fixture-${++fixtureCounter}.csv`,
        );

        await writeFile(path, content, 'utf8');

        const session = await NativeCsvSession.open(
            path,
            options,
        );

        sessions.push(session);

        return session;
    }

    // ========================================================
    // Exclusive operations
    // ========================================================

    it('should reject overlapping reads', async () => {
        const session = await openSession(
            100,
            {
                chunkSize: 25,
            },
        );

        const reading = session.nextChunk();

        try {
            const error = await captureNativeError(
                () => session.nextChunk(),
            );

            expect(error.code).toBe(
                'CSV_SESSION_BUSY',
            );
        } finally {
            await reading;
        }

        expect(session.isBusy()).toBe(false);
    });

    it('should reject metadata while reading', async () => {
        const session = await openSession();

        const reading = session.nextChunk();

        try {
            const error = await captureNativeError(
                () => session.statistics(),
            );

            expect(error.code).toBe(
                'CSV_SESSION_BUSY',
            );
        } finally {
            await reading;
        }
    });

    it('should release busy state after metadata operations', async () => {
        const session = await openSession();

        await session.headers();

        expect(session.isBusy()).toBe(false);

        await session.statistics();

        expect(session.isBusy()).toBe(false);

        await session.state();

        expect(session.isBusy()).toBe(false);
    });

    // ========================================================
    // Read versus cancellation
    // ========================================================

    it('should preserve statistics during repeated read-cancel races', async () => {
        for (
            let index = 0;
            index < RACE_ITERATIONS;
            index++
        ) {
            const session = await openSession(
                1_000,
                {
                    chunkSize: 100,
                },
            );

            const results = await Promise.allSettled([
                session.nextChunk(),
                session.cancel(),
            ] as const);

            const [reading, cancelling] = results;

            expect(cancelling.status).toBe(
                'fulfilled',
            );

            let delivered = 0n;

            if (reading.status === 'fulfilled') {
                expect(reading.value?.records)
                    .toHaveLength(100);

                delivered = BigInt(
                    reading.value?.records.length ?? 0,
                );
            } else {
                const error = parseNativeError(
                    reading.reason,
                );

                expect(error.code).toBe(
                    'CSV_CANCELLED',
                );
            }

            const statistics =
                await session.statistics();

            expect(
                BigInt(statistics.recordsDelivered),
            ).toBe(delivered);

            expect(
                BigInt(statistics.recordsRead),
            ).toBeGreaterThanOrEqual(delivered);

            expect(
                BigInt(statistics.undeliveredRecords),
            ).toBe(
                BigInt(statistics.recordsRead)
                    - delivered,
            );

            expect(await session.state())
                .toBe('Cancelled');

            expect(session.isBusy()).toBe(false);

            await session.close();
        }
    }, 30_000);

    // ========================================================
    // Read versus close
    // ========================================================

    it('should preserve statistics during repeated read-close races', async () => {
        for (
            let index = 0;
            index < RACE_ITERATIONS;
            index++
        ) {
            const session = await openSession(
                1_000,
                {
                    chunkSize: 100,
                },
            );

            const [reading, closing] =
                await Promise.allSettled([
                    session.nextChunk(),
                    session.close(),
                ] as const);

            expect(closing.status).toBe(
                'fulfilled',
            );

            let delivered = 0n;

            if (reading.status === 'fulfilled') {
                expect(reading.value?.records)
                    .toHaveLength(100);

                delivered = BigInt(
                    reading.value?.records.length ?? 0,
                );
            } else {
                const error = parseNativeError(
                    reading.reason,
                );

                expect([
                    'CSV_CANCELLED',
                    'CSV_SESSION_CLOSED',
                ]).toContain(error.code);
            }

            const statistics =
                await session.statistics();

            expect(
                BigInt(statistics.recordsDelivered),
            ).toBe(delivered);

            expect(await session.state())
                .toBe('Closed');

            expect(session.isBusy()).toBe(false);
        }
    }, 30_000);

    // ========================================================
    // Mixed lifecycle operations
    // ========================================================

    it('should handle mixed cancellation and close requests', async () => {
        const session = await openSession(
            1_000,
            {
                chunkSize: 100,
            },
        );

        const reading = session.nextChunk();

        const operations = [
            session.cancel(),
            session.close(),
            session.cancel(),
            session.close(),
            session.cancel(),
            session.close(),
        ];

        const results = await Promise.allSettled([
            reading,
            ...operations,
        ]);

        const readResult = results[0];

        if (readResult?.status === 'rejected') {
            const error = parseNativeError(
                readResult.reason,
            );

            expect([
                'CSV_CANCELLED',
                'CSV_SESSION_CLOSED',
            ]).toContain(error.code);
        }

        for (const result of results.slice(1)) {
            expect(result.status).toBe(
                'fulfilled',
            );
        }

        expect(await session.state())
            .toBe('Closed');

        expect(session.isBusy()).toBe(false);
    });

    it('should prevent new reads after requesting close', async () => {
        const session = await openSession();

        const closing = session.close();

        try {
            for (let index = 0; index < 10; index++) {
                const error = await captureNativeError(
                    () => session.nextChunk(),
                );

                expect(error.code).toBe(
                    'CSV_SESSION_CLOSED',
                );
            }
        } finally {
            await closing;
        }
    });

    // ========================================================
    // Metadata versus close
    // ========================================================

    it('should close while metadata operation is pending', async () => {
        const session = await openSession();

        const [metadata, closing] =
            await Promise.allSettled([
                session.headers(),
                session.close(),
            ] as const);

        expect(metadata.status).toBe(
            'fulfilled',
        );

        expect(closing.status).toBe(
            'fulfilled',
        );

        expect(await session.state())
            .toBe('Closed');

        const headers = await session.headers();

        expect(headers?.names).toEqual([
            'id',
            'name',
        ]);
    });

    it('should preserve statistics across concurrent close', async () => {
        const session = await openSession(
            100,
            {
                chunkSize: 10,
            },
        );

        await session.nextChunk();

        const [statistics, closing] =
            await Promise.allSettled([
                session.statistics(),
                session.close(),
            ] as const);

        expect(statistics.status).toBe(
            'fulfilled',
        );

        expect(closing.status).toBe(
            'fulfilled',
        );

        const finalStatistics =
            await session.statistics();

        if (statistics.status === 'fulfilled') {
            expect(finalStatistics)
                .toEqual(statistics.value);
        }

        expect(finalStatistics.recordsDelivered)
            .toBe('10');
    });

    // ========================================================
    // Record integrity
    // ========================================================

    it('should preserve record and chunk ordering', async () => {
        const session = await openSession(
            1_000,
            {
                chunkSize: 25,
            },
        );

        const ids: string[] = [];

        let expectedChunk = 1n;

        let expectedRecord = 1n;

        while (true) {
            const chunk = await session.nextChunk();

            if (chunk == null) {
                break;
            }

            expect(BigInt(chunk.chunkNumber))
                .toBe(expectedChunk++);

            for (const record of chunk.records) {
                expect(
                    BigInt(record.position.recordNumber),
                ).toBe(expectedRecord++);

                ids.push(record.values[0]!);
            }
        }

        expect(ids).toHaveLength(1_000);

        expect(new Set(ids).size).toBe(1_000);

        expect(ids).toEqual(
            Array.from(
                { length: 1_000 },
                (_, index) => String(index + 1),
            ),
        );

        const statistics =
            await session.statistics();

        expect(statistics.recordsDelivered)
            .toBe('1000');

        expect(statistics.chunksDelivered)
            .toBe('40');

        expect(statistics.undeliveredRecords)
            .toBe('0');
    });

    // ========================================================
    // Error preservation
    // ========================================================

    it('should preserve original rejection after lifecycle cleanup', async () => {
        const session = await openContent(
            'id,name\n1,Alice\n2\n',
            {
                errorPolicy: 'FailFast',
            },
        );

        const error = await captureNativeError(
            () => session.nextChunk(),
        );

        expect(error.code).toBe(
            'CSV_RECORD_REJECTED',
        );

        await session.cancel();

        expect(await session.state())
            .toBe('Failed');

        await session.close();

        expect(await session.state())
            .toBe('Closed');

        expect(error.code).toBe(
            'CSV_RECORD_REJECTED',
        );
    });

    it('should release busy state after failed operation', async () => {
        const session = await openContent(
            'id,name\n1,Alice\n2\n',
            {
                errorPolicy: 'FailFast',
            },
        );

        await captureNativeError(
            () => session.nextChunk(),
        );

        expect(session.isBusy()).toBe(false);

        expect(await session.state())
            .toBe('Failed');

        await session.close();

        expect(session.isBusy()).toBe(false);
    });

    // ========================================================
    // Independent sessions
    // ========================================================

    it('should isolate concurrent lifecycle operations across sessions', async () => {
        const opened = await Promise.all(
            Array.from(
                { length: 8 },
                () => openSession(
                    100,
                    {
                        chunkSize: 10,
                    },
                ),
            ),
        );

        await Promise.all(
            opened.map(async (session, index) => {
                if (index % 2 === 0) {
                    await session.close();

                    expect(await session.state())
                        .toBe('Closed');

                    return;
                }

                let count = 0;

                while (true) {
                    const chunk =
                        await session.nextChunk();

                    if (chunk == null) {
                        break;
                    }

                    count += chunk.records.length;
                }

                expect(count).toBe(100);

                expect(await session.state())
                    .toBe('Completed');
            }),
        );
    });

    // ========================================================
    // Resource cleanup
    // ========================================================

    it('should allow file removal after close while session remains alive', async () => {
        const path = join(
            directory,
            'resource-cleanup.csv',
        );

        await writeFile(
            path,
            createCsv(100),
            'utf8',
        );

        const session = await NativeCsvSession.open(
            path,
        );

        sessions.push(session);

        await session.close();

        await rm(path);

        expect(await session.state())
            .toBe('Closed');

        const headers = await session.headers();

        expect(headers?.names).toEqual([
            'id',
            'name',
        ]);
    });
});

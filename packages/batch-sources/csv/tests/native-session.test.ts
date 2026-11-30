
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
} from 'vitest';

import {
    mkdtemp,
    writeFile,
    rm,
} from 'node:fs/promises';

import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
    NativeCsvSession,
    type NativeCsvReaderOptions,
} from '../index.js';

// ============================================================
// Error transport contract
// ============================================================

const CSV_ERROR_PREFIX = 'TYORM_CSV_ERROR:';

interface NativeErrorPayload {
    version: number;
    code: string;
    message: string;

    position?: {
        recordNumber: string;
        lineStart: string;
        lineEnd: string;
        byteOffset: string;
    };

    details: Record<string, unknown>;
}

async function captureNativeError(
    operation: () => unknown | Promise<unknown>,
): Promise<NativeErrorPayload> {
    let received: unknown;

    try {
        await operation();
    } catch (error) {
        received = error;
    }

    if (!(received instanceof Error)) {
        throw new Error(
            'Expected a native CSV error',
        );
    }

    expect(
        received.message.startsWith(CSV_ERROR_PREFIX),
    ).toBe(true);

    const payload = JSON.parse(
        received.message.slice(CSV_ERROR_PREFIX.length),
    ) as NativeErrorPayload;

    expect(payload.version).toBe(1);

    expect(typeof payload.code).toBe('string');

    expect(typeof payload.message).toBe('string');

    return payload;
}

// ============================================================
// Native CSV session integration
// ============================================================

describe('NativeCsvSession', () => {
    let directory: string;

    let fixtureNumber: number;

    const sessions: NativeCsvSession[] = [];

    beforeEach(async () => {
        directory = await mkdtemp(
            join(tmpdir(), 'tyorm-csv-'),
        );

        fixtureNumber = 0;
    });

    afterEach(async () => {
        try {
            await Promise.all(
                sessions.map(
                    async session => {
                        await session.close();
                    },
                ),
            );
        } finally {
            sessions.length = 0;

            await rm(directory, {
                recursive: true,
                force: true,
            });
        }
    });

    // --------------------------------------------------------
    // Fixtures
    // --------------------------------------------------------

    async function fixture(
        content: string | Buffer,
    ): Promise<string> {
        fixtureNumber++;

        const path = join(
            directory,
            `data-${fixtureNumber}.csv`,
        );

        await writeFile(path, content);

        return path;
    }

    async function openSession(
        content: string | Buffer,
        options?: NativeCsvReaderOptions,
    ): Promise<NativeCsvSession> {
        const path = await fixture(content);

        const session =
            await NativeCsvSession.open(path, options);

        sessions.push(session);

        return session;
    }

    // ========================================================
    // Session initialization
    // ========================================================

    it('should open a native CSV session', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n',
        );

        expect(session)
            .toBeInstanceOf(NativeCsvSession);

        expect(await session.state())
            .toBe('Active');
    });

    it('should return a promise when opening a session', async () => {
        const path = await fixture(
            'id,name\n1,Alice\n',
        );

        const operation = NativeCsvSession.open(path);

        expect(operation).toBeInstanceOf(Promise);

        const session = await operation;

        sessions.push(session);

        expect(session)
            .toBeInstanceOf(NativeCsvSession);
    });

    // ========================================================
    // Headers
    // ========================================================

    it('should return CSV headers', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n',
        );

        const headers = await session.headers();

        expect(headers?.names)
            .toEqual(['id', 'name']);

        expect(headers?.count).toBe('2');

        expect(headers?.wasNormalized).toBe(false);
    });

    it('should return no headers when disabled', async () => {
        const session = await openSession(
            '1,Alice\n2,Bob\n',
            {
                hasHeaders: false,
            },
        );

        const headers = await session.headers();

        expect(headers == null).toBe(true);

        const chunk = await session.nextChunk();

        expect(chunk?.recordCount).toBe('2');
    });

    it('should preserve original normalized headers', async () => {
        const session = await openSession(
            ' id , name \n1,Alice\n',
            {
                trim: 'Headers',
            },
        );

        const headers = await session.headers();

        expect(headers?.names)
            .toEqual(['id', 'name']);

        expect(headers?.originalNames)
            .toEqual([' id ', ' name ']);

        expect(headers?.wasNormalized).toBe(true);

        expect(headers?.normalizedCount).toBe('2');
    });

    // ========================================================
    // Chunk processing
    // ========================================================

    it('should read a CSV chunk', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n2,Bob\n',
        );

        const chunk = await session.nextChunk();

        expect(chunk).toBeDefined();

        expect(chunk?.chunkNumber).toBe('1');

        expect(chunk?.recordCount).toBe('2');

        expect(chunk?.validCount).toBe('2');

        expect(chunk?.invalidCount).toBe('0');

        expect(chunk?.payloadBytes).toBe('10');

        expect(chunk?.records[0]?.values)
            .toEqual(['1', 'Alice']);

        expect(chunk?.records[0]?.valid)
            .toBe(true);
    });

    it('should read multiple chunks in order', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n2,Bob\n3,Charlie\n',
            {
                chunkSize: 1,
            },
        );

        const first = await session.nextChunk();

        const second = await session.nextChunk();

        const third = await session.nextChunk();

        expect(first?.chunkNumber).toBe('1');

        expect(second?.chunkNumber).toBe('2');

        expect(third?.chunkNumber).toBe('3');

        expect(first?.records[0]?.values[0])
            .toBe('1');

        expect(second?.records[0]?.values[0])
            .toBe('2');

        expect(third?.records[0]?.values[0])
            .toBe('3');

        expect(
            (await session.nextChunk()) == null,
        ).toBe(true);
    });

    it('should preserve record positions', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n2,Bob\n',
        );

        const chunk = await session.nextChunk();

        const first = chunk?.records[0];

        const second = chunk?.records[1];

        expect(first?.position.recordNumber)
            .toBe('1');

        expect(first?.position.lineStart)
            .toBe('2');

        expect(first?.position.lineEnd)
            .toBe('2');

        expect(first?.position.byteOffset)
            .toBe('8');

        expect(second?.position.recordNumber)
            .toBe('2');

        expect(second?.position.lineStart)
            .toBe('3');

        expect(second?.position.byteOffset)
            .toBe('16');
    });

    it('should preserve Unicode values', async () => {
        const session = await openSession(
            'id,name\n1,José\n2,東京\n3,😀\n',
        );

        const chunk = await session.nextChunk();

        expect(
            chunk?.records.map(
                record => record.values[1],
            ),
        ).toEqual([
            'José',
            '東京',
            '😀',
        ]);
    });

    it('should preserve invalid records in continue mode', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n2\n3,Charlie\n',
            {
                errorPolicy: 'ContinueOnError',
            },
        );

        const chunk = await session.nextChunk();

        expect(chunk?.recordCount).toBe('3');

        expect(chunk?.validCount).toBe('2');

        expect(chunk?.invalidCount).toBe('1');

        const invalid = chunk?.records[1];

        expect(invalid?.valid).toBe(false);

        expect(invalid?.hasAnomalies).toBe(true);

        expect(
            invalid?.anomalies.map(
                anomaly => anomaly.code,
            ),
        ).toContain('InvalidColumnCount');
    });

    // ========================================================
    // Statistics and lifecycle
    // ========================================================

    it('should return session statistics', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n2,Bob\n',
        );

        const initial = await session.statistics();

        expect(initial.recordsRead).toBe('0');

        expect(initial.recordsDelivered).toBe('0');

        await session.nextChunk();

        const statistics = await session.statistics();

        expect(statistics.recordsRead).toBe('2');

        expect(statistics.recordsDelivered).toBe('2');

        expect(statistics.validRecords).toBe('2');

        expect(statistics.invalidRecords).toBe('0');

        expect(statistics.chunksDelivered).toBe('1');

        expect(statistics.payloadBytesDelivered)
            .toBe('10');

        expect(statistics.undeliveredRecords)
            .toBe('0');
    });

    it('should complete session at EOF', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n',
        );

        while ((await session.nextChunk()) != null) {
            // Consume all available chunks.
        }

        expect(await session.state())
            .toBe('Completed');

        expect(
            (await session.nextChunk()) == null,
        ).toBe(true);
    });

    it('should close a session', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n',
        );

        await session.close();

        expect(await session.state())
            .toBe('Closed');
    });

    it('should allow repeated close', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n',
        );

        await session.close();

        await session.close();

        expect(await session.state())
            .toBe('Closed');
    });

    // ========================================================
    // Structured error propagation
    // ========================================================

    it('should reject reads after close', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n',
        );

        await session.close();

        const error = await captureNativeError(
            () => session.nextChunk(),
        );

        expect(error.code)
            .toBe('CSV_SESSION_CLOSED');
    });

    it('should reject missing files', async () => {
        const path = join(
            directory,
            'missing.csv',
        );

        const error = await captureNativeError(
            () => NativeCsvSession.open(path),
        );

        expect(error.code).toBe('CSV_IO_ERROR');
    });

    it('should reject invalid options', async () => {
        const path = await fixture(
            'id,name\n1,Alice\n',
        );

        const error = await captureNativeError(
            () => NativeCsvSession.open(
                path,
                {
                    chunkSize: 0,
                },
            ),
        );

        expect(error.code)
            .toBe('CSV_INVALID_OPTION');

        expect(error.details.field)
            .toBe('chunk_size');
    });

    it('should preserve encoding mismatch errors', async () => {
        const path = await fixture(
            Buffer.from([
                0xff, 0xfe,
                0x69, 0x00,
                0x64, 0x00,
            ]),
        );

        const error = await captureNativeError(
            () => NativeCsvSession.open(
                path,
                {
                    encoding: 'Utf8',
                },
            ),
        );

        expect(error.code)
            .toBe('CSV_ENCODING_MISMATCH');

        expect(error.details.requestedEncoding)
            .toBe('Utf8');

        expect(error.details.detectedEncoding)
            .toBe('Utf16Le');
    });

    // ========================================================
    // Operation guard and concurrency
    // ========================================================

    it('should release operation guard after a failed task', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n2\n',
            {
                errorPolicy: 'FailFast',
            },
        );

        const error = await captureNativeError(
            () => session.nextChunk(),
        );

        expect(error.code)
            .toBe('CSV_RECORD_REJECTED');

        expect(error.position?.recordNumber)
            .toBe('2');

        // These operations must not fail with SESSION_BUSY.
        expect(await session.state())
            .toBe('Failed');

        const statistics = await session.statistics();

        expect(statistics.recordsRead).toBe('2');

        expect(statistics.recordsDelivered).toBe('0');

        expect(statistics.undeliveredRecords).toBe('2');

        await session.close();

        expect(await session.state())
            .toBe('Closed');
    });

    it('should reject overlapping operations and allow independent sessions', async () => {
        const firstSession = await openSession(
            'id,name\n1,Alice\n2,Bob\n',
            {
                chunkSize: 1,
            },
        );

        const secondSession = await openSession(
            'id,name\n3,Charlie\n4,David\n',
            {
                chunkSize: 1,
            },
        );

        const firstRead = firstSession.nextChunk();

        const secondRead = secondSession.nextChunk();

        const results = Promise.all([
            firstRead,
            secondRead,
        ]);

        try {
            const error = await captureNativeError(
                () => firstSession.nextChunk(),
            );

            expect(error.code)
                .toBe('CSV_SESSION_BUSY');
        } finally {
            await results;
        }

        const [first, second] = await results;

        expect(first?.records[0]?.values[0])
            .toBe('1');

        expect(second?.records[0]?.values[0])
            .toBe('3');

        // Both operation guards must be released.
        const [nextFirst, nextSecond] =
            await Promise.all([
                firstSession.nextChunk(),
                secondSession.nextChunk(),
            ]);

        expect(nextFirst?.chunkNumber).toBe('2');

        expect(nextSecond?.chunkNumber).toBe('2');

        expect(nextFirst?.records[0]?.values[0])
            .toBe('2');

        expect(nextSecond?.records[0]?.values[0])
            .toBe('4');
    });
});

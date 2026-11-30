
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
// Native error protocol
// ============================================================

const ERROR_PREFIX = 'TYORM_CSV_ERROR:';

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

describe('NativeCsvSession safe close', () => {
    let directory: string;

    let fixtureCounter: number;

    let sessions: NativeCsvSession[];

    beforeEach(async () => {
        directory = await mkdtemp(
            join(tmpdir(), 'tyorm-csv-close-'),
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
        content = 'id,name\n1,Alice\n2,Bob\n',
        options?: NativeCsvReaderOptions,
    ): Promise<NativeCsvSession> {
        const path = join(
            directory,
            `fixture-${++fixtureCounter}.csv`,
        );

        await writeFile(
            path,
            content,
            'utf8',
        );

        const session = await NativeCsvSession.open(
            path,
            options,
        );

        sessions.push(session);

        return session;
    }

    // ========================================================
    // Basic close
    // ========================================================

    it('should expose close as a Promise', async () => {
        const session = await openSession();

        const closing = session.close();

        try {
            expect(closing).toBeInstanceOf(Promise);
        } finally {
            await closing;
        }
    });

    it('should close an idle session', async () => {
        const session = await openSession();

        await session.close();

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    it('should allow repeated close', async () => {
        const session = await openSession();

        await session.close();

        await session.close();

        await session.close();

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    it('should reject reads after close', async () => {
        const session = await openSession();

        await session.close();

        const error = await captureNativeError(
            () => session.nextChunk(),
        );

        expect(error.code).toBe('CSV_SESSION_CLOSED');
    });

    it('should reject new reads immediately after close request', async () => {
        const session = await openSession();

        const closing = session.close();

        try {
            const error = await captureNativeError(
                () => session.nextChunk(),
            );

            expect(error.code).toBe(
                'CSV_SESSION_CLOSED',
            );
        } finally {
            await closing;
        }
    });

    // ========================================================
    // Metadata
    // ========================================================

    it('should preserve headers after close', async () => {
        const session = await openSession();

        await session.close();

        const headers = await session.headers();

        expect(headers?.names).toEqual([
            'id',
            'name',
        ]);
    });

    it('should preserve statistics after close', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n2,Bob\n',
            {
                chunkSize: 1,
            },
        );

        await session.nextChunk();

        const before = await session.statistics();

        await session.close();

        const after = await session.statistics();

        expect(after).toEqual(before);

        expect(after.recordsDelivered).toBe('1');
    });

    it('should report busy during closed metadata operation', async () => {
        const session = await openSession();

        await session.close();

        const operation = session.statistics();

        try {
            expect(session.isBusy()).toBe(true);
        } finally {
            await operation;
        }

        expect(session.isBusy()).toBe(false);
    });

    it('should reject concurrent closed metadata operations', async () => {
        const session = await openSession();

        await session.close();

        const operation = session.statistics();

        try {
            const error = await captureNativeError(
                () => session.headers(),
            );

            expect(error.code).toBe(
                'CSV_SESSION_BUSY',
            );
        } finally {
            await operation;
        }
    });

    // ========================================================
    // Terminal states
    // ========================================================

    it('should close a completed session', async () => {
        const session = await openSession();

        while ((await session.nextChunk()) != null) { }

        expect(
            await session.state(),
        ).toBe('Completed');

        await session.close();

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    it('should close a cancelled session', async () => {
        const session = await openSession();

        await session.cancel();

        await session.close();

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    it('should close a failed session', async () => {
        const session = await openSession(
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

        await session.close();

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    it('should preserve closed state after cancellation', async () => {
        const session = await openSession();

        await session.close();

        await session.cancel();

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    // ========================================================
    // Concurrent close
    // ========================================================

    it('should allow concurrent close requests', async () => {
        const session = await openSession();

        await Promise.all([
            session.close(),
            session.close(),
            session.close(),
            session.close(),
        ]);

        expect(
            await session.state(),
        ).toBe('Closed');

        expect(session.isBusy()).toBe(false);
    });

    it('should close during pending read', async () => {
        const session = await openSession(
            'id,name\n' +
            '1,Alice\n'.repeat(20_000),
            {
                chunkSize: 10_000,
            },
        );

        const reading = session.nextChunk();

        const closing = session.close();

        const [readResult, closeResult] =
            await Promise.allSettled([
                reading,
                closing,
            ]);

        expect(closeResult.status).toBe(
            'fulfilled',
        );

        if (readResult.status === 'rejected') {
            const error = parseNativeError(
                readResult.reason,
            );

            expect([
                'CSV_CANCELLED',
                'CSV_SESSION_CLOSED',
            ]).toContain(error.code);
        } else {
            expect(
                readResult.value?.records,
            ).toHaveLength(10_000);
        }

        expect(session.isBusy()).toBe(false);

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    it('should reject additional reads while closing', async () => {
        const session = await openSession(
            'id,name\n' +
            '1,Alice\n'.repeat(20_000),
            {
                chunkSize: 10_000,
            },
        );

        const reading = session.nextChunk();

        const closing = session.close();

        const pending = Promise.allSettled([
            reading,
            closing,
        ]);

        try {
            const error = await captureNativeError(
                () => session.nextChunk(),
            );

            expect(error.code).toBe(
                'CSV_SESSION_CLOSED',
            );
        } finally {
            await pending;
        }

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    it('should allow concurrent close and cancel', async () => {
        const session = await openSession();

        await Promise.all([
            session.close(),
            session.cancel(),
        ]);

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    it('should allow repeated close during pending read', async () => {
        const session = await openSession();

        const reading = session.nextChunk();

        const results = await Promise.allSettled([
            reading,
            session.close(),
            session.close(),
            session.close(),
        ]);

        for (const result of results.slice(1)) {
            expect(result.status).toBe('fulfilled');
        }

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    // ========================================================
    // Independent sessions
    // ========================================================

    it('should keep independent sessions isolated', async () => {
        const first = await openSession();

        const second = await openSession();

        await first.close();

        expect(
            await first.state(),
        ).toBe('Closed');

        expect(
            await second.state(),
        ).toBe('Active');

        const chunk = await second.nextChunk();

        expect(chunk?.records).toHaveLength(2);
    });

    it('should close one session while reading another', async () => {
        const first = await openSession();

        const second = await openSession();

        const [, chunk] = await Promise.all([
            first.close(),
            second.nextChunk(),
        ]);

        expect(chunk?.records).toHaveLength(2);

        expect(
            await first.state(),
        ).toBe('Closed');
    });
});

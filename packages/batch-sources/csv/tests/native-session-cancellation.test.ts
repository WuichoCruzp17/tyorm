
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

describe('NativeCsvSession cancellation', () => {
    let directory: string;

    let fixtureCounter: number;

    let sessions: NativeCsvSession[];

    beforeEach(async () => {
        directory = await mkdtemp(
            join(tmpdir(), 'tyorm-csv-cancel-'),
        );

        fixtureCounter = 0;

        sessions = [];
    });

    afterEach(async () => {
        try {
            for (const session of sessions) {
                await session.cancel();

                await session.close();
            }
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
    // Busy state
    // ========================================================

    it('should initialize without busy state', async () => {
        const session = await openSession();

        expect(session.isBusy()).toBe(false);
    });

    it('should expose busy state synchronously', async () => {
        const session = await openSession();

        expect(
            typeof session.isBusy(),
        ).toBe('boolean');
    });

    it('should report busy during a pending read', async () => {
        const session = await openSession();

        const operation = session.nextChunk();

        try {
            expect(session.isBusy()).toBe(true);
        } finally {
            await operation;
        }

        expect(session.isBusy()).toBe(false);
    });

    it('should release busy state after a read', async () => {
        const session = await openSession();

        await session.nextChunk();

        expect(session.isBusy()).toBe(false);
    });

    // ========================================================
    // Cancellation
    // ========================================================

    it('should expose cancellation as a Promise', async () => {
        const session = await openSession();

        const operation = session.cancel();

        try {
            expect(operation).toBeInstanceOf(Promise);
        } finally {
            await operation;
        }
    });

    it('should cancel an idle session', async () => {
        const session = await openSession();

        await session.cancel();

        expect(
            await session.state(),
        ).toBe('Cancelled');
    });

    it('should allow repeated cancellation', async () => {
        const session = await openSession();

        await session.cancel();

        await session.cancel();

        expect(
            await session.state(),
        ).toBe('Cancelled');
    });

    it('should reject reads after cancellation', async () => {
        const session = await openSession();

        await session.cancel();

        const error = await captureNativeError(
            () => session.nextChunk(),
        );

        expect(error.code).toBe('CSV_CANCELLED');
    });

    it('should release busy state after a cancelled read', async () => {
        const session = await openSession();

        await session.cancel();

        await captureNativeError(
            () => session.nextChunk(),
        );

        expect(session.isBusy()).toBe(false);
    });

    // ========================================================
    // Metadata and statistics
    // ========================================================

    it('should preserve headers after cancellation', async () => {
        const session = await openSession();

        await session.cancel();

        const headers = await session.headers();

        expect(headers?.names).toEqual([
            'id',
            'name',
        ]);
    });

    it('should preserve delivered statistics', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n2,Bob\n',
            {
                chunkSize: 1,
            },
        );

        await session.nextChunk();

        const before = await session.statistics();

        await session.cancel();

        const after = await session.statistics();

        expect(after).toEqual(before);

        expect(after.recordsDelivered).toBe('1');

        expect(after.chunksDelivered).toBe('1');
    });

    it('should not deliver records after cancellation', async () => {
        const session = await openSession();

        await session.cancel();

        await captureNativeError(
            () => session.nextChunk(),
        );

        const statistics = await session.statistics();

        expect(statistics.recordsDelivered).toBe('0');

        expect(statistics.chunksDelivered).toBe('0');
    });

    // ========================================================
    // Terminal states
    // ========================================================

    it('should preserve completed state', async () => {
        const session = await openSession();

        while ((await session.nextChunk()) != null) {
            // Consume all records.
        }

        await session.cancel();

        expect(
            await session.state(),
        ).toBe('Completed');
    });

    it('should preserve closed state', async () => {
        const session = await openSession();

        await session.close();

        await session.cancel();

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    it('should allow closing a cancelled session', async () => {
        const session = await openSession();

        await session.cancel();

        await session.close();

        expect(
            await session.state(),
        ).toBe('Closed');
    });

    // ========================================================
    // Concurrent operations
    // ========================================================

    it('should allow cancellation during a pending read', async () => {
        const content =
            'id,name\n' +
            '1,Alice\n'.repeat(20_000);

        const session = await openSession(
            content,
            {
                chunkSize: 10_000,
            },
        );

        const reading = session.nextChunk();

        const cancelling = session.cancel();

        const [readResult, cancelResult] =
            await Promise.allSettled([
                reading,
                cancelling,
            ]);

        expect(cancelResult.status).toBe('fulfilled');

        if (readResult.status === 'rejected') {
            const error = parseNativeError(
                readResult.reason,
            );

            expect(error.code).toBe('CSV_CANCELLED');
        } else {
            expect(readResult.value).not.toBeNull();

            expect(readResult.value).not.toBeUndefined();
        }

        expect(session.isBusy()).toBe(false);

        expect(
            await session.state(),
        ).toBe('Cancelled');

        const error = await captureNativeError(
            () => session.nextChunk(),
        );

        expect(error.code).toBe('CSV_CANCELLED');
    });

    it('should allow concurrent cancellation requests', async () => {
        const session = await openSession();

        await Promise.all([
            session.cancel(),
            session.cancel(),
            session.cancel(),
            session.cancel(),
        ]);

        expect(
            await session.state(),
        ).toBe('Cancelled');

        expect(session.isBusy()).toBe(false);
    });

    it('should keep independent sessions isolated', async () => {
        const first = await openSession();

        const second = await openSession();

        await first.cancel();

        expect(
            await first.state(),
        ).toBe('Cancelled');

        expect(
            await second.state(),
        ).toBe('Active');

        const chunk = await second.nextChunk();

        expect(chunk?.records).toHaveLength(2);
    });

    it('should not affect reads in independent sessions', async () => {
        const first = await openSession();

        const second = await openSession();

        const [_, chunk] = await Promise.all([
            first.cancel(),
            second.nextChunk(),
        ]);

        expect(chunk?.records).toHaveLength(2);

        expect(
            await first.state(),
        ).toBe('Cancelled');
    });

    it('should preserve failed state after cancellation', async () => {
        const session = await openSession(
            'id,name\n1,Alice\n2\n',
            {
                errorPolicy: 'FailFast',
            },
        );

        const error = await captureNativeError(
            () => session.nextChunk(),
        );

        expect(error.code).toBe('CSV_RECORD_REJECTED');

        await session.cancel();

        expect(
            await session.state(),
        ).toBe('Failed');
    });
});


import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import {
    mkdtemp,
    writeFile,
    rm,
} from 'node:fs/promises';

import {
    tmpdir,
} from 'node:os';

import {
    join,
} from 'node:path';

import {
    CsvSource,
    CsvSessionState,
    CsvCancelledError,
    CsvSessionClosedError,
    CsvOptionValidationError,
    CsvRecordRejectedError,
    CsvErrorPolicy,
    type CsvSourceOptions,
} from '../typescript/index.js';

describe('CsvSource AbortSignal integration', () => {

    let directory: string;

    let path: string;

    let sources: CsvSource[];

    const fixture =
        'id,name\n'
        + '1,Alice\n'
        + '2,Bob\n'
        + '3,Carol\n'
        + '4,David\n'
        + '5,Eve\n';

    beforeEach(async () => {

        directory = await mkdtemp(
            join(tmpdir(), 'tyorm-csv-abort-'),
        );

        path = join(directory, 'data.csv');

        await writeFile(path, fixture);

        sources = [];
    });

    afterEach(async () => {

        try {

            const results = await Promise.allSettled(
                sources.map(source => source.close()),
            );

            expect(
                results.filter(
                    result => result.status === 'rejected',
                ),
            ).toHaveLength(0);

        } finally {

            vi.restoreAllMocks();

            await rm(directory, {
                recursive: true,
                force: true,
            });
        }
    });

    async function openSource(
        options: CsvSourceOptions = {},
    ): Promise<CsvSource> {

        const source = await CsvSource.open(
            path,
            options,
        );

        sources.push(source);

        return source;
    }

    // ========================================================
    // Opening and validation
    // ========================================================

    it('should remain compatible without a signal', async () => {

        const source = await openSource();

        expect(
            (await source.nextChunk())?.recordCount,
        ).toBe(5);
    });

    it('should accept an active signal', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
        });

        expect(await source.state())
            .toBe(CsvSessionState.Active);
    });

    it('should reject invalid signal values', async () => {

        await expect(
            openSource({
                signal: {} as AbortSignal,
            }),
        ).rejects.toBeInstanceOf(
            CsvOptionValidationError,
        );
    });

    it('should reject an already aborted signal', async () => {

        const controller = new AbortController();

        controller.abort();

        await expect(
            openSource({
                signal: controller.signal,
            }),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );
    });

    it('should reject before attempting native file access', async () => {

        const controller = new AbortController();

        controller.abort();

        await expect(
            CsvSource.open(
                join(directory, 'missing.csv'),
                {
                    signal: controller.signal,
                },
            ),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );
    });

    it('should preserve the abort reason during open', async () => {

        const controller = new AbortController();

        const reason = new Error('Batch stopped');

        controller.abort(reason);

        await expect(
            openSource({
                signal: controller.signal,
            }),
        ).rejects.toMatchObject({
            code: 'CSV_CANCELLED',
            cause: reason,
        });
    });

    it('should handle cancellation during native opening', async () => {

        const controller = new AbortController();

        const opening = CsvSource.open(path, {
            signal: controller.signal,
        });

        controller.abort('Opening cancelled');

        await expect(opening).rejects.toBeInstanceOf(
            CsvCancelledError,
        );

        // Particularly useful on Windows to verify
        // that the file handle was released.
        await rm(path);
    });

    // ========================================================
    // Manual reading
    // ========================================================

    it('should cancel before the first read', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
        });

        controller.abort();

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );

        expect(await source.state())
            .toBe(CsvSessionState.Cancelled);

        expect(
            (await source.statistics()).recordsDelivered,
        ).toBe(0n);
    });

    it('should cancel between chunks', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
            chunkSize: 1,
        });

        expect(
            (await source.nextChunk())?.chunkNumber,
        ).toBe(1n);

        controller.abort();

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );

        expect(
            (await source.statistics()).recordsDelivered,
        ).toBe(1n);
    });

    it('should preserve the abort reason between chunks', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
            chunkSize: 1,
        });

        await source.nextChunk();

        const reason = new Error('Consumer stopped');

        controller.abort(reason);

        await expect(
            source.nextChunk(),
        ).rejects.toMatchObject({
            code: 'CSV_CANCELLED',
            cause: reason,
        });
    });

    it('should support cancellation during an active read', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
            chunkSize: 1,
        });

        const pending = source.nextChunk();

        controller.abort();

        const [result] = await Promise.allSettled([
            pending,
        ]);

        if (result?.status === 'rejected') {

            expect(result.reason)
                .toBeInstanceOf(CsvCancelledError);

        } else {

            expect(result?.status).toBe('fulfilled');

            if (result?.status === 'fulfilled') {

                expect(result.value?.chunkNumber)
                    .toBe(1n);
            }
        }

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );

        expect(await source.state())
            .toBe(CsvSessionState.Cancelled);
    });

    // ========================================================
    // Asynchronous iteration
    // ========================================================

    it('should propagate signal cancellation through iteration', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
            chunkSize: 1,
        });

        let chunks = 0;

        async function consume(): Promise<void> {

            for await (const chunk of source) {

                expect(chunk.chunkNumber).toBe(1n);

                chunks++;

                controller.abort();
            }
        }

        await expect(
            consume(),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );

        expect(chunks).toBe(1);
    });

    it('should release iterator ownership after cancellation', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
            chunkSize: 1,
        });

        const iterator = source[Symbol.asyncIterator]();

        await iterator.next();

        controller.abort();

        await expect(
            iterator.next(),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );

        expect(await iterator.next()).toEqual({
            done: true,
            value: undefined,
        });

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );
    });

    it('should preserve consumer errors', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
            chunkSize: 1,
        });

        const originalError = new Error(
            'Database operation failed',
        );

        async function consume(): Promise<void> {

            for await (const chunk of source) {

                expect(chunk.chunkNumber).toBe(1n);

                controller.abort();

                throw originalError;
            }
        }

        await expect(
            consume(),
        ).rejects.toBe(originalError);
    });

    it('should preserve independent FailFast errors', async () => {

        const controller = new AbortController();

        await writeFile(
            path,
            'id,name\n1,Alice\n2\n',
        );

        const source = await openSource({
            signal: controller.signal,
            errorPolicy: CsvErrorPolicy.FailFast,
        });

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvRecordRejectedError,
        );

        expect(await source.state())
            .toBe(CsvSessionState.Failed);
    });

    // ========================================================
    // Cancellation coalescing
    // ========================================================

    it('should share concurrent cancellation promises', async () => {

        const source = await openSource();

        const first = source.cancel();

        const second = source.cancel();

        expect(first).toBe(second);

        await Promise.all([first, second]);

        expect(await source.state())
            .toBe(CsvSessionState.Cancelled);
    });

    it('should combine manual and signal cancellation', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
        });

        const manual = source.cancel();

        controller.abort();

        expect(source.cancel()).toBe(manual);

        await manual;

        expect(await source.state())
            .toBe(CsvSessionState.Cancelled);
    });

    // ========================================================
    // Listener cleanup
    // ========================================================

    it('should remove the listener after EOF', async () => {

        const controller = new AbortController();

        const remove = vi.spyOn(
            controller.signal,
            'removeEventListener',
        );

        const source = await openSource({
            signal: controller.signal,
        });

        for await (const chunk of source) {

            expect(chunk.recordCount).toBeGreaterThan(0);
        }

        expect(remove).toHaveBeenCalledTimes(1);

        expect(await source.state())
            .toBe(CsvSessionState.Completed);
    });

    it('should ignore signal abortion after EOF', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
        });

        while (await source.nextChunk() !== null) {
            // Consume all chunks.
        }

        controller.abort();

        expect(await source.nextChunk()).toBeNull();

        expect(await source.state())
            .toBe(CsvSessionState.Completed);
    });

    it('should remove the listener on close', async () => {

        const controller = new AbortController();

        const remove = vi.spyOn(
            controller.signal,
            'removeEventListener',
        );

        const source = await openSource({
            signal: controller.signal,
        });

        await source.close();

        expect(remove).toHaveBeenCalledTimes(1);
    });

    it('should ignore signal abortion after close', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
        });

        await source.close();

        controller.abort();

        expect(await source.state())
            .toBe(CsvSessionState.Closed);

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvSessionClosedError,
        );
    });

    it('should share concurrent close promises', async () => {

        const source = await openSource();

        const first = source.close();

        const second = source.close();

        expect(first).toBe(second);

        await Promise.all([first, second]);

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should handle concurrent abortion and close', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
        });

        controller.abort();

        await Promise.all([
            source.cancel(),
            source.close(),
        ]);

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    // ========================================================
    // Standard AbortSignal utilities
    // ========================================================

    it('should support AbortSignal.timeout', async () => {

        const signal = AbortSignal.timeout(0);

        // Wait for the actual abort event instead of
        // relying on an arbitrary sleep duration.
        await new Promise<void>(resolve => {

            if (signal.aborted) {

                resolve();

                return;
            }

            // Keep the event loop alive because Node.js
            // timeout signals use an unref'ed timer.
            const keepAlive = setTimeout(
                () => undefined,
                1000,
            );

            signal.addEventListener('abort', () => {

                clearTimeout(keepAlive);

                resolve();

            }, { once: true });
        });

        await expect(
            openSource({ signal }),
        ).rejects.toMatchObject({
            code: 'CSV_CANCELLED',
            cause: expect.objectContaining({
                name: 'TimeoutError',
            }),
        });
    });

    it('should support AbortSignal.any', async () => {

        const first = new AbortController();

        const second = new AbortController();

        const source = await openSource({
            signal: AbortSignal.any([
                first.signal,
                second.signal,
            ]),
        });

        second.abort('Combined cancellation');

        await expect(
            source.nextChunk(),
        ).rejects.toMatchObject({
            code: 'CSV_CANCELLED',
            cause: 'Combined cancellation',
        });
    });

    // ========================================================
    // Session isolation
    // ========================================================

    it('should isolate independent cancellation signals', async () => {

        const firstController = new AbortController();

        const secondController = new AbortController();

        const first = await openSource({
            signal: firstController.signal,
        });

        const second = await openSource({
            signal: secondController.signal,
        });

        firstController.abort();

        await expect(
            first.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );

        expect(
            (await second.nextChunk())?.recordCount,
        ).toBe(5);
    });

    it('should support one signal across multiple sources', async () => {

        const controller = new AbortController();

        const first = await openSource({
            signal: controller.signal,
        });

        const second = await openSource({
            signal: controller.signal,
        });

        controller.abort();

        const results = await Promise.allSettled([
            first.nextChunk(),
            second.nextChunk(),
        ]);

        for (const result of results) {

            expect(result.status).toBe('rejected');

            if (result.status === 'rejected') {

                expect(result.reason)
                    .toBeInstanceOf(CsvCancelledError);
            }
        }

        expect(await first.state())
            .toBe(CsvSessionState.Cancelled);

        expect(await second.state())
            .toBe(CsvSessionState.Cancelled);
    });
});

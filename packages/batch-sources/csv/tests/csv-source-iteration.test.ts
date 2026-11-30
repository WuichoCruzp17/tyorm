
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

import {
    tmpdir,
} from 'node:os';

import {
    join,
} from 'node:path';

import {
    CsvSource,
    CsvErrorPolicy,
    CsvSessionState,
    CsvSessionBusyError,
    CsvSessionClosedError,
    CsvCancelledError,
    CsvRecordRejectedError,
    type CsvSourceOptions,
} from '../typescript/index.js';

describe('CsvSource asynchronous iteration', () => {

    let directory: string;

    let fixtureCounter: number;

    let sources: CsvSource[];

    beforeEach(async () => {

        directory = await mkdtemp(
            join(tmpdir(), 'tyorm-csv-iteration-'),
        );

        fixtureCounter = 0;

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

            await rm(directory, {
                recursive: true,
                force: true,
            });
        }
    });

    async function openSource(
        content: string,
        options: CsvSourceOptions = {},
    ): Promise<CsvSource> {

        const path = join(
            directory,
            `data-${++fixtureCounter}.csv`,
        );

        await writeFile(path, content);

        const source = await CsvSource.open(
            path,
            options,
        );

        sources.push(source);

        return source;
    }

    const fixture =
        'id,name\n'
        + '1,Alice\n'
        + '2,Bob\n'
        + '3,Carol\n'
        + '4,David\n'
        + '5,Eve\n';

    // ========================================================
    // Basic iteration
    // ========================================================

    it('should consume all CSV records using for-await-of', async () => {

        const source = await openSource(fixture, {
            chunkSize: 2,
        });

        const ids: string[] = [];

        for await (const chunk of source) {

            for (const record of chunk.records) {

                ids.push(record.values[0]!);
            }
        }

        expect(ids).toEqual(['1', '2', '3', '4', '5']);
    });

    it('should preserve chunk ordering', async () => {

        const source = await openSource(fixture, {
            chunkSize: 2,
        });

        const numbers: bigint[] = [];

        for await (const chunk of source) {

            numbers.push(chunk.chunkNumber);
        }

        expect(numbers).toEqual([1n, 2n, 3n]);
    });

    it('should handle empty CSV files', async () => {

        const source = await openSource('');

        let chunks = 0;

        for await (const chunk of source) {

            expect(chunk.recordCount).toBeGreaterThan(0);

            chunks++;
        }

        expect(chunks).toBe(0);
    });

    it('should handle header-only CSV files', async () => {

        const source = await openSource('id,name\n');

        let records = 0;

        for await (const chunk of source) {

            records += chunk.recordCount;
        }

        expect(records).toBe(0);

        expect((await source.headers())?.names)
            .toEqual(['id', 'name']);
    });

    it('should expose Completed after full iteration', async () => {

        const source = await openSource(fixture);

        for await (const chunk of source) {

            expect(chunk.recordCount).toBeGreaterThan(0);
        }

        expect(await source.state())
            .toBe(CsvSessionState.Completed);
    });

    it('should not close the source automatically at EOF', async () => {

        const source = await openSource(fixture);

        for await (const chunk of source) {

            expect(chunk.recordCount).toBeGreaterThan(0);
        }

        expect(await source.state())
            .toBe(CsvSessionState.Completed);

        expect((await source.statistics()).recordsDelivered)
            .toBe(5n);
    });

    // ========================================================
    // Backpressure
    // ========================================================

    it('should not read when creating an iterator', async () => {

        const source = await openSource(fixture);

        const iterator = source[Symbol.asyncIterator]();

        try {

            const statistics = await source.statistics();

            expect(statistics.recordsRead).toBe(0n);

            expect(statistics.chunksDelivered).toBe(0n);

        } finally {

            await iterator.return?.();
        }
    });

    it('should deliver only requested chunks', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        const iterator = source[Symbol.asyncIterator]();

        try {

            await iterator.next();

            const first = await source.statistics();

            expect(first.recordsDelivered).toBe(1n);

            expect(first.chunksDelivered).toBe(1n);

            await iterator.next();

            const second = await source.statistics();

            expect(second.recordsDelivered).toBe(2n);

            expect(second.chunksDelivered).toBe(2n);

        } finally {

            await iterator.return?.();
        }
    });

    it('should not prefetch while processing a chunk', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        for await (const chunk of source) {

            expect(chunk.chunkNumber).toBe(1n);

            const before = await source.statistics();

            await new Promise<void>(
                resolve => setTimeout(resolve, 30),
            );

            const after = await source.statistics();

            expect(after.recordsRead)
                .toBe(before.recordsRead);

            expect(after.recordsDelivered)
                .toBe(before.recordsDelivered);

            expect(after.chunksDelivered).toBe(1n);

            break;
        }
    });

    // ========================================================
    // Exclusive ownership
    // ========================================================

    it('should reject a second active iterator', async () => {

        const source = await openSource(fixture);

        const first = source[Symbol.asyncIterator]();

        try {

            expect(
                () => source[Symbol.asyncIterator](),
            ).toThrow(CsvSessionBusyError);

        } finally {

            await first.return?.();
        }
    });

    it('should reject manual reads during iteration', async () => {

        const source = await openSource(fixture);

        const iterator = source[Symbol.asyncIterator]();

        try {

            await expect(
                source.nextChunk(),
            ).rejects.toBeInstanceOf(CsvSessionBusyError);

        } finally {

            await iterator.return?.();
        }
    });

    it('should reject iterator creation during a manual read', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        const pending = source.nextChunk();

        try {

            expect(
                () => source[Symbol.asyncIterator](),
            ).toThrow(CsvSessionBusyError);

        } finally {

            await pending;
        }
    });

    it('should reject overlapping iterator reads', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        const iterator = source[Symbol.asyncIterator]();

        try {

            const results = await Promise.allSettled([
                iterator.next(),
                iterator.next(),
            ]);

            expect(results[0]?.status).toBe('fulfilled');

            const rejected = results[1];

            expect(rejected?.status).toBe('rejected');

            if (rejected?.status !== 'rejected') {

                throw new Error(
                    'Expected concurrent read rejection',
                );
            }

            expect(rejected.reason)
                .toBeInstanceOf(CsvSessionBusyError);

            const next = await iterator.next();

            expect(next.done).toBe(false);

            if (!next.done) {

                expect(next.value.chunkNumber).toBe(2n);
            }

        } finally {

            await iterator.return?.();
        }
    });

    it('should allow metadata reads between chunks', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        for await (const chunk of source) {

            expect(chunk.chunkNumber).toBe(1n);

            expect(source.isBusy()).toBe(false);

            expect((await source.headers())?.count)
                .toBe(2);

            expect(
                (await source.statistics()).recordsDelivered,
            ).toBe(1n);

            expect(await source.state())
                .toBe(CsvSessionState.Active);

            break;
        }
    });

    // ========================================================
    // Early termination and resumption
    // ========================================================

    it('should release ownership when a loop breaks', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        for await (const chunk of source) {

            expect(chunk.chunkNumber).toBe(1n);

            break;
        }

        const next = await source.nextChunk();

        expect(next?.chunkNumber).toBe(2n);
    });

    it('should resume from the current cursor', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        const numbers: bigint[] = [];

        for await (const chunk of source) {

            numbers.push(chunk.chunkNumber);

            break;
        }

        for await (const chunk of source) {

            numbers.push(chunk.chunkNumber);
        }

        expect(numbers).toEqual([
            1n,
            2n,
            3n,
            4n,
            5n,
        ]);
    });

    it('should allow iteration after a manual read', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        expect((await source.nextChunk())?.chunkNumber)
            .toBe(1n);

        const numbers: bigint[] = [];

        for await (const chunk of source) {

            numbers.push(chunk.chunkNumber);
        }

        expect(numbers).toEqual([2n, 3n, 4n, 5n]);
    });

    it('should release ownership on return before reading', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        const iterator = source[Symbol.asyncIterator]();

        await iterator.return?.();

        expect((await source.nextChunk())?.chunkNumber)
            .toBe(1n);
    });

    it('should not release a newer iteration owner', async () => {

        const source = await openSource(fixture);

        const first = source[Symbol.asyncIterator]();

        await first.return?.();

        const second = source[Symbol.asyncIterator]();

        try {

            await first.return?.();

            await expect(
                source.nextChunk(),
            ).rejects.toBeInstanceOf(CsvSessionBusyError);

            expect(
                () => source[Symbol.asyncIterator](),
            ).toThrow(CsvSessionBusyError);

        } finally {

            await second.return?.();
        }
    });

    it('should not restart a completed source', async () => {

        const source = await openSource(fixture);

        for await (const chunk of source) {

            expect(chunk.recordCount).toBeGreaterThan(0);
        }

        let chunks = 0;

        for await (const chunk of source) {

            expect(chunk.recordCount).toBeGreaterThan(0);

            chunks++;
        }

        expect(chunks).toBe(0);
    });

    // ========================================================
    // Error propagation
    // ========================================================

    it('should preserve consumer errors and release ownership', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        const originalError = new Error('Database failure');

        async function consume(): Promise<void> {

            for await (const chunk of source) {

                expect(chunk.chunkNumber).toBe(1n);

                throw originalError;
            }
        }

        await expect(consume()).rejects.toBe(originalError);

        expect((await source.nextChunk())?.chunkNumber)
            .toBe(2n);
    });

    it('should propagate explicit iterator throw errors', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        const iterator = source[Symbol.asyncIterator]();

        const originalError = new Error('Consumer failure');

        await expect(
            iterator.throw!(originalError),
        ).rejects.toBe(originalError);

        expect((await source.nextChunk())?.chunkNumber)
            .toBe(1n);
    });

    it('should propagate FailFast errors', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n2\n',
            {
                errorPolicy: CsvErrorPolicy.FailFast,
            },
        );

        const iterator = source[Symbol.asyncIterator]();

        await expect(
            iterator.next(),
        ).rejects.toBeInstanceOf(CsvRecordRejectedError);

        expect(await source.state())
            .toBe(CsvSessionState.Failed);

        expect(await iterator.next()).toEqual({
            done: true,
            value: undefined,
        });

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(CsvSessionClosedError);
    });

    it('should preserve invalid records under ContinueOnError', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n2\n3,Carol\n',
            {
                chunkSize: 1,
                errorPolicy: CsvErrorPolicy.ContinueOnError,
            },
        );

        const validity: boolean[] = [];

        for await (const chunk of source) {

            validity.push(chunk.records[0]!.valid);
        }

        expect(validity).toEqual([
            true,
            false,
            true,
        ]);
    });

    // ========================================================
    // Cancellation and close
    // ========================================================

    it('should propagate cancellation during iteration', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        const iterator = source[Symbol.asyncIterator]();

        await iterator.next();

        await source.cancel();

        await expect(
            iterator.next(),
        ).rejects.toBeInstanceOf(CsvCancelledError);

        expect(await source.state())
            .toBe(CsvSessionState.Cancelled);

        expect(await iterator.next()).toEqual({
            done: true,
            value: undefined,
        });
    });

    it('should propagate session closure during iteration', async () => {

        const source = await openSource(fixture, {
            chunkSize: 1,
        });

        const iterator = source[Symbol.asyncIterator]();

        await iterator.next();

        await source.close();

        await expect(
            iterator.next(),
        ).rejects.toBeInstanceOf(CsvSessionClosedError);

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    // ========================================================
    // Independent sessions
    // ========================================================

    it('should support concurrent independent iterators', async () => {

        const first = await openSource(fixture, {
            chunkSize: 1,
        });

        const second = await openSource(fixture, {
            chunkSize: 2,
        });

        async function consume(
            source: CsvSource,
        ): Promise<string[]> {

            const ids: string[] = [];

            for await (const chunk of source) {

                for (const record of chunk.records) {

                    ids.push(record.values[0]!);
                }
            }

            return ids;
        }

        const results = await Promise.all([
            consume(first),
            consume(second),
        ]);

        expect(results).toEqual([
            ['1', '2', '3', '4', '5'],
            ['1', '2', '3', '4', '5'],
        ]);
    });
});

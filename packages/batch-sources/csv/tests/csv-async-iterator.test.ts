
import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import type {
    CsvChunk,
} from '../typescript/contracts/index.js';

import {
    CsvSessionBusyError,
} from '../typescript/errors/index.js';

import {
    CsvAsyncIterator,
} from '../typescript/iteration/index.js';

function createChunk(
    number: bigint = 1n,
): CsvChunk {

    return {
        chunkNumber: number,
        records: [],
        payloadBytes: 0n,
        recordCount: 0,
        validCount: 0,
        invalidCount: 0,
    };
}

function createDeferred<T>() {

    let resolve!: (value: T) => void;

    let reject!: (reason?: unknown) => void;

    const promise = new Promise<T>(
        (resolvePromise, rejectPromise) => {

            resolve = resolvePromise;

            reject = rejectPromise;
        },
    );

    return {
        promise,
        resolve,
        reject,
    };
}

describe('CsvAsyncIterator', () => {

    it('should implement the async iterable protocol', () => {

        const iterator = new CsvAsyncIterator({
            read: vi.fn(async () => null),
            release: vi.fn(),
        });

        expect(iterator[Symbol.asyncIterator]())
            .toBe(iterator);
    });

    it('should not read when constructed', () => {

        const read = vi.fn(async () => null);

        new CsvAsyncIterator({
            read,
            release: vi.fn(),
        });

        expect(read).not.toHaveBeenCalled();
    });

    it('should return the next chunk', async () => {

        const chunk = createChunk();

        const iterator = new CsvAsyncIterator({
            read: vi.fn(async () => chunk),
            release: vi.fn(),
        });

        expect(await iterator.next()).toEqual({
            done: false,
            value: chunk,
        });
    });

    it('should request exactly one chunk per next call', async () => {

        const read = vi.fn(async () => createChunk());

        const iterator = new CsvAsyncIterator({
            read,
            release: vi.fn(),
        });

        await iterator.next();

        expect(read).toHaveBeenCalledTimes(1);

        await iterator.next();

        expect(read).toHaveBeenCalledTimes(2);
    });

    it('should preserve chunk order', async () => {

        const chunks = [
            createChunk(1n),
            createChunk(2n),
            createChunk(3n),
        ];

        const iterator = new CsvAsyncIterator({
            read: vi.fn(async () => chunks.shift() ?? null),
            release: vi.fn(),
        });

        const numbers: bigint[] = [];

        for await (const chunk of iterator) {

            numbers.push(chunk.chunkNumber);
        }

        expect(numbers).toEqual([1n, 2n, 3n]);
    });

    it('should finish when the source reaches EOF', async () => {

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({
            read: vi.fn(async () => null),
            release,
        });

        expect(await iterator.next()).toEqual({
            done: true,
            value: undefined,
        });

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should not read again after EOF', async () => {

        const read = vi.fn(async () => null);

        const iterator = new CsvAsyncIterator({
            read,
            release: vi.fn(),
        });

        await iterator.next();

        await iterator.next();

        await iterator.next();

        expect(read).toHaveBeenCalledTimes(1);
    });

    it('should support early return', async () => {

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({
            read: vi.fn(async () => createChunk()),
            release,
        });

        await iterator.next();

        expect(await iterator.return()).toEqual({
            done: true,
            value: undefined,
        });

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should support return before the first read', async () => {

        const read = vi.fn(async () => createChunk());

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({
            read,
            release,
        });

        await iterator.return();

        expect(read).not.toHaveBeenCalled();

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should make return idempotent', async () => {

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({
            read: vi.fn(async () => null),
            release,
        });

        await iterator.return();

        await iterator.return();

        await iterator.return();

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should not read after early return', async () => {

        const read = vi.fn(async () => createChunk());

        const iterator = new CsvAsyncIterator({
            read,
            release: vi.fn(),
        });

        await iterator.return();

        expect(await iterator.next()).toEqual({
            done: true,
            value: undefined,
        });

        expect(read).not.toHaveBeenCalled();
    });

    it('should propagate the original error from throw', async () => {

        const originalError = new Error('Consumer failure');

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({
            read: vi.fn(async () => null),
            release,
        });

        await expect(
            iterator.throw(originalError),
        ).rejects.toBe(originalError);

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should propagate throw after finalization', async () => {

        const originalError = new Error('Consumer failure');

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({
            read: vi.fn(async () => null),
            release,
        });

        await iterator.return();

        await expect(
            iterator.throw(originalError),
        ).rejects.toBe(originalError);

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should preserve read errors', async () => {

        const originalError = new Error('Read failure');

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({

            read: vi.fn(async () => {
                throw originalError;
            }),

            release,
        });

        await expect(
            iterator.next(),
        ).rejects.toBe(originalError);

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should remain finished after a read error', async () => {

        const read = vi.fn(async () => {
            throw new Error('Read failure');
        });

        const iterator = new CsvAsyncIterator({
            read,
            release: vi.fn(),
        });

        await expect(iterator.next()).rejects.toThrow();

        expect(await iterator.next()).toEqual({
            done: true,
            value: undefined,
        });

        expect(read).toHaveBeenCalledTimes(1);
    });

    it('should reject overlapping next calls', async () => {

        const deferred = createDeferred<CsvChunk | null>();

        const read = vi.fn(() => deferred.promise);

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({
            read,
            release,
        });

        const pending = iterator.next();

        try {

            await expect(
                iterator.next(),
            ).rejects.toBeInstanceOf(CsvSessionBusyError);

            expect(read).toHaveBeenCalledTimes(1);

            expect(release).not.toHaveBeenCalled();

        } finally {

            deferred.resolve(createChunk());

            await pending;
        }

        await iterator.return();

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should reject return during a pending read', async () => {

        const deferred = createDeferred<CsvChunk | null>();

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({
            read: () => deferred.promise,
            release,
        });

        const pending = iterator.next();

        try {

            await expect(
                iterator.return(),
            ).rejects.toBeInstanceOf(CsvSessionBusyError);

            expect(release).not.toHaveBeenCalled();

        } finally {

            deferred.resolve(createChunk());

            await pending;
        }

        await iterator.return();

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should reject throw during a pending read', async () => {

        const deferred = createDeferred<CsvChunk | null>();

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({
            read: () => deferred.promise,
            release,
        });

        const pending = iterator.next();

        try {

            await expect(
                iterator.throw(new Error('Consumer failure')),
            ).rejects.toBeInstanceOf(CsvSessionBusyError);

            expect(release).not.toHaveBeenCalled();

        } finally {

            deferred.resolve(createChunk());

            await pending;
        }

        await iterator.return();
    });

    it('should release ownership when a loop breaks', async () => {

        const release = vi.fn();

        const read = vi.fn(async () => createChunk());

        const iterator = new CsvAsyncIterator({
            read,
            release,
        });

        for await (const chunk of iterator) {

            expect(chunk.chunkNumber).toBe(1n);

            break;
        }

        expect(read).toHaveBeenCalledTimes(1);

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should release ownership on consumer failure', async () => {

        const originalError = new Error('Consumer failure');

        const release = vi.fn();

        const iterator = new CsvAsyncIterator({
            read: vi.fn(async () => createChunk()),
            release,
        });

        async function consume(): Promise<void> {

            for await (const chunk of iterator) {

                expect(chunk.chunkNumber).toBe(1n);

                throw originalError;
            }
        }

        await expect(consume()).rejects.toBe(originalError);

        expect(release).toHaveBeenCalledTimes(1);
    });

    it('should not prefetch while the consumer is processing', async () => {

        const processing = createDeferred<void>();

        const entered = createDeferred<void>();

        const read = vi.fn(async () => createChunk());

        const iterator = new CsvAsyncIterator({
            read,
            release: vi.fn(),
        });

        const consumer = (async () => {

            for await (const chunk of iterator) {

                expect(chunk.chunkNumber).toBe(1n);

                entered.resolve(undefined);

                await processing.promise;

                break;
            }
        })();

        await entered.promise;

        try {

            await Promise.resolve();

            expect(read).toHaveBeenCalledTimes(1);

        } finally {

            processing.resolve(undefined);

            await consumer;
        }

        expect(read).toHaveBeenCalledTimes(1);
    });
});

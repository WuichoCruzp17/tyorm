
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
    CsvSessionClosedError,
    CsvCancelledError,
    CsvRecordRejectedError,
    CsvInternalError,
    CsvErrorPolicy,
    type CsvSourceOptions,
} from '../typescript/index.js';

describe('CsvSource resource management', () => {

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
            join(tmpdir(), 'tyorm-csv-disposal-'),
        );

        path = join(directory, 'data.csv');

        await writeFile(path, fixture);

        sources = [];
    });

    afterEach(async () => {

        // Restore injected cleanup failures before
        // attempting actual native resource cleanup.
        vi.restoreAllMocks();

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
    // Disposal protocol
    // ========================================================

    it('should implement AsyncDisposable', async () => {

        const source: AsyncDisposable =
            await openSource();

        expect(
            typeof source[Symbol.asyncDispose],
        ).toBe('function');
    });

    it('should close the source through asyncDispose', async () => {

        const source = await openSource();

        await source[Symbol.asyncDispose]();

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should support repeated disposal', async () => {

        const source = await openSource();

        await source[Symbol.asyncDispose]();

        await source[Symbol.asyncDispose]();

        await source[Symbol.asyncDispose]();

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should share the explicit close promise', async () => {

        const source = await openSource();

        const close = source.close();

        const dispose = source[Symbol.asyncDispose]();

        expect(dispose).toBe(close);

        await Promise.all([close, dispose]);
    });

    it('should share concurrent disposal promises', async () => {

        const source = await openSource();

        const first = source[Symbol.asyncDispose]();

        const second = source[Symbol.asyncDispose]();

        const third = source.close();

        expect(first).toBe(second);

        expect(second).toBe(third);

        await Promise.all([
            first,
            second,
            third,
        ]);

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    // ========================================================
    // Lexical resource ownership
    // ========================================================

    it('should close an unused source at scope exit', async () => {

        const source = await openSource();

        {

            await using resource = source;

            expect(await resource.state())
                .toBe(CsvSessionState.Active);
        }

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should close after full iteration', async () => {

        const source = await openSource({
            chunkSize: 2,
        });

        {

            await using resource = source;

            let records = 0;

            for await (const chunk of resource) {

                records += chunk.recordCount;
            }

            expect(records).toBe(5);

            expect(await resource.state())
                .toBe(CsvSessionState.Completed);
        }

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should close after early function return', async () => {

        const source = await openSource({
            chunkSize: 1,
        });

        async function execute(): Promise<bigint> {

            await using resource = source;

            const chunk = await resource.nextChunk();

            return chunk?.chunkNumber ?? 0n;
        }

        expect(await execute()).toBe(1n);

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should close after a consumer exception', async () => {

        const source = await openSource({
            chunkSize: 1,
        });

        const originalError = new Error(
            'Database operation failed',
        );

        async function execute(): Promise<void> {

            await using resource = source;

            for await (const chunk of resource) {

                expect(chunk.chunkNumber).toBe(1n);

                throw originalError;
            }
        }

        await expect(
            execute(),
        ).rejects.toBe(originalError);

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should allow explicit close inside an await-using scope', async () => {

        const source = await openSource();

        {

            await using resource = source;

            await resource.close();

            expect(await resource.state())
                .toBe(CsvSessionState.Closed);
        }

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    // ========================================================
    // Iteration lifecycle
    // ========================================================

    it('should preserve source ownership after loop break', async () => {

        const source = await openSource({
            chunkSize: 1,
        });

        {

            await using resource = source;

            for await (const chunk of resource) {

                expect(chunk.chunkNumber).toBe(1n);

                break;
            }

            expect(await resource.state())
                .toBe(CsvSessionState.Active);

            expect(
                (await resource.nextChunk())?.chunkNumber,
            ).toBe(2n);
        }

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should allow iteration resumption before disposal', async () => {

        const source = await openSource({
            chunkSize: 1,
        });

        const numbers: bigint[] = [];

        {

            await using resource = source;

            for await (const chunk of resource) {

                numbers.push(chunk.chunkNumber);

                break;
            }

            for await (const chunk of resource) {

                numbers.push(chunk.chunkNumber);
            }
        }

        expect(numbers).toEqual([
            1n,
            2n,
            3n,
            4n,
            5n,
        ]);

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should reject manual reads after disposal', async () => {

        const source = await openSource();

        await source[Symbol.asyncDispose]();

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvSessionClosedError,
        );
    });

    it('should reject new iterators after disposal', async () => {

        const source = await openSource();

        await source[Symbol.asyncDispose]();

        expect(
            () => source[Symbol.asyncIterator](),
        ).toThrow(CsvSessionClosedError);
    });

    it('should invalidate an abandoned iterator', async () => {

        const source = await openSource();

        const iterator = source[Symbol.asyncIterator]();

        await source[Symbol.asyncDispose]();

        await expect(
            iterator.next(),
        ).rejects.toBeInstanceOf(
            CsvSessionClosedError,
        );

        expect(await iterator.next()).toEqual({
            done: true,
            value: undefined,
        });
    });

    it('should allow finalization of an iterator after disposal', async () => {

        const source = await openSource();

        const iterator = source[Symbol.asyncIterator]();

        await source[Symbol.asyncDispose]();

        expect(await iterator.return?.()).toEqual({
            done: true,
            value: undefined,
        });

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should close while a native read is pending', async () => {

        const source = await openSource({
            chunkSize: 1,
        });

        const reading = source.nextChunk();

        const disposing = source[Symbol.asyncDispose]();

        const [readResult, disposeResult] =
            await Promise.allSettled([
                reading,
                disposing,
            ]);

        expect(disposeResult.status)
            .toBe('fulfilled');

        if (readResult.status === 'rejected') {

            expect(
                readResult.reason instanceof CsvCancelledError
                || readResult.reason instanceof CsvSessionClosedError,
            ).toBe(true);

        } else {

            expect(readResult.value?.chunkNumber)
                .toBe(1n);
        }

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    // ========================================================
    // Metadata and statistics
    // ========================================================

    it('should preserve statistics after disposal', async () => {

        const source = await openSource({
            chunkSize: 2,
        });

        {

            await using resource = source;

            await resource.nextChunk();
        }

        const statistics = await source.statistics();

        expect(statistics.recordsDelivered)
            .toBe(2n);

        expect(statistics.chunksDelivered)
            .toBe(1n);
    });

    it('should preserve headers after disposal', async () => {

        const source = await openSource();

        await source[Symbol.asyncDispose]();

        const headers = await source.headers();

        expect(headers?.names).toEqual([
            'id',
            'name',
        ]);
    });

    // ========================================================
    // Cancellation and listener cleanup
    // ========================================================

    it('should remove the abort listener during disposal', async () => {

        const controller = new AbortController();

        const remove = vi.spyOn(
            controller.signal,
            'removeEventListener',
        );

        const source = await openSource({
            signal: controller.signal,
        });

        {

            await using resource = source;

            expect(await resource.state())
                .toBe(CsvSessionState.Active);
        }

        expect(remove).toHaveBeenCalledTimes(1);
    });

    it('should ignore signal cancellation after disposal', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
        });

        await source[Symbol.asyncDispose]();

        const cancel = vi.spyOn(source, 'cancel');

        controller.abort();

        expect(cancel).not.toHaveBeenCalled();

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should close a cancelled source', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
        });

        {

            await using resource = source;

            controller.abort('Stopped');

            await expect(
                resource.nextChunk(),
            ).rejects.toBeInstanceOf(
                CsvCancelledError,
            );

            expect(await resource.state())
                .toBe(CsvSessionState.Cancelled);
        }

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should close when cancellation escapes the scope', async () => {

        const controller = new AbortController();

        const source = await openSource({
            signal: controller.signal,
        });

        async function execute(): Promise<void> {

            await using resource = source;

            controller.abort('Stopped');

            await resource.nextChunk();
        }

        await expect(
            execute(),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    // ========================================================
    // Error preservation
    // ========================================================

    it('should close a failed native session', async () => {

        await writeFile(
            path,
            'id,name\n1,Alice\n2\n',
        );

        const source = await openSource({
            errorPolicy: CsvErrorPolicy.FailFast,
        });

        async function execute(): Promise<void> {

            await using resource = source;

            await resource.nextChunk();
        }

        await expect(
            execute(),
        ).rejects.toBeInstanceOf(
            CsvRecordRejectedError,
        );

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should propagate disposal errors', async () => {

        const source = await openSource();

        const cleanupError = new CsvInternalError(
            'Injected cleanup failure',
        );

        const close = vi.spyOn(
            source,
            'close',
        ).mockRejectedValue(cleanupError);

        try {

            async function execute(): Promise<void> {

                await using resource = source;

                expect(resource).toBe(source);
            }

            await expect(
                execute(),
            ).rejects.toBe(cleanupError);

        } finally {

            close.mockRestore();

            await source.close();
        }
    });

    it('should preserve processing and disposal failures', async () => {

        const source = await openSource();

        const processingError = new Error(
            'Database operation failed',
        );

        const cleanupError = new CsvInternalError(
            'Injected cleanup failure',
        );

        const close = vi.spyOn(
            source,
            'close',
        ).mockRejectedValue(cleanupError);

        try {

            async function execute(): Promise<void> {

                await using resource = source;

                expect(resource).toBe(source);

                throw processingError;
            }

            await expect(
                execute(),
            ).rejects.toMatchObject({

                name: 'SuppressedError',

                error: cleanupError,

                suppressed: processingError,
            });

        } finally {

            close.mockRestore();

            await source.close();
        }
    });

    // ========================================================
    // Native resource release
    // ========================================================

    it('should release the native file after disposal', async () => {

        const source = await openSource({
            chunkSize: 1,
        });

        {

            await using resource = source;

            await resource.nextChunk();
        }

        expect(await source.state())
            .toBe(CsvSessionState.Closed);

        // Useful regression check on Windows.
        await rm(path);
    });

    it('should dispose independent sources in the same scope', async () => {

        const first = await openSource({
            chunkSize: 1,
        });

        const second = await openSource({
            chunkSize: 2,
        });

        {

            await using firstResource = first;

            await using secondResource = second;

            await Promise.all([
                firstResource.nextChunk(),
                secondResource.nextChunk(),
            ]);
        }

        expect(await first.state())
            .toBe(CsvSessionState.Closed);

        expect(await second.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should support repeated open and disposal cycles', async () => {

        for (let index = 0; index < 50; index++) {

            await using source = await CsvSource.open(
                path,
                {
                    chunkSize: 1,
                },
            );

            expect(
                (await source.nextChunk())?.chunkNumber,
            ).toBe(1n);
        }

        await rm(path);
    });
});

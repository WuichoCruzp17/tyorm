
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
    CsvEncoding,
    CsvTrim,
    CsvErrorPolicy,
    CsvSessionState,
    CsvError,
    CsvErrorCode,
    CsvOptionValidationError,
    CsvIoError,
    CsvEncodingError,
    CsvSessionClosedError,
    CsvSessionBusyError,
    CsvCancelledError,
    CsvRecordRejectedError,
    type CsvSourceOptions,
} from '../typescript/index.js';

describe('CsvSource native integration', () => {

    let directory: string;

    let fixtureCounter: number;

    let sources: CsvSource[];

    beforeEach(async () => {

        directory = await mkdtemp(
            join(tmpdir(), 'tyorm-csv-source-'),
        );

        fixtureCounter = 0;

        sources = [];
    });

    afterEach(async () => {

        try {

            const results = await Promise.allSettled(
                sources.map(source => source.close()),
            );

            const failures = results.filter(
                result => result.status === 'rejected',
            );

            expect(failures).toHaveLength(0);

        } finally {

            await rm(directory, {
                recursive: true,
                force: true,
            });
        }
    });

    async function createFixture(
        content: string | Buffer,
    ): Promise<string> {

        const path = join(
            directory,
            `data-${++fixtureCounter}.csv`,
        );

        await writeFile(path, content);

        return path;
    }

    async function openSource(
        content: string | Buffer,
        options: CsvSourceOptions = {},
    ): Promise<CsvSource> {

        const path = await createFixture(content);

        const source = await CsvSource.open(
            path,
            options,
        );

        sources.push(source);

        return source;
    }

    // ========================================================
    // Open
    // ========================================================

    it('should open a CSV source', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n',
        );

        expect(source).toBeInstanceOf(CsvSource);

        expect(await source.state())
            .toBe(CsvSessionState.Active);
    });

    it('should expose a non-busy source after opening', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n',
        );

        expect(source.isBusy()).toBe(false);
    });

    it('should reject empty file paths', async () => {

        await expect(
            CsvSource.open(''),
        ).rejects.toBeInstanceOf(
            CsvOptionValidationError,
        );
    });

    it('should reject paths containing NUL characters', async () => {

        await expect(
            CsvSource.open('invalid\0.csv'),
        ).rejects.toBeInstanceOf(
            CsvOptionValidationError,
        );
    });

    it('should reject missing files with typed IO errors', async () => {

        await expect(
            CsvSource.open(
                join(directory, 'missing.csv'),
            ),
        ).rejects.toBeInstanceOf(CsvIoError);
    });

    it('should reject invalid reader options', async () => {

        const path = await createFixture(
            'id,name\n1,Alice\n',
        );

        await expect(
            CsvSource.open(path, {
                chunkSize: 0,
            }),
        ).rejects.toMatchObject({
            code: CsvErrorCode.InvalidOption,
            field: 'chunkSize',
        });
    });

    it('should reject unsupported AbortSignal options', async () => {

        const path = await createFixture(
            'id,name\n1,Alice\n',
        );

        await expect(
            CsvSource.open(path, {
                signal: new AbortController().signal,
            }),
        ).rejects.toMatchObject({
            code: CsvErrorCode.InvalidOption,
            field: 'signal',
        });
    });

    // ========================================================
    // Headers
    // ========================================================

    it('should return public header metadata', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n',
        );

        const headers = await source.headers();

        expect(headers?.names)
            .toEqual(['id', 'name']);

        expect(headers?.count).toBe(2);

        expect(headers?.wasNormalized).toBe(false);
    });

    it('should normalize header metadata', async () => {

        const source = await openSource(
            ' id , name \n1,Alice\n',
            {
                trim: CsvTrim.Headers,
            },
        );

        const headers = await source.headers();

        expect(headers?.names)
            .toEqual(['id', 'name']);

        expect(headers?.originalNames)
            .toEqual([' id ', ' name ']);

        expect(headers?.normalizedCount).toBe(2);
    });

    it('should return null when headers are disabled', async () => {

        const source = await openSource(
            '1,Alice\n2,Bob\n',
            {
                hasHeaders: false,
            },
        );

        expect(await source.headers()).toBeNull();
    });

    // ========================================================
    // Chunks
    // ========================================================

    it('should return public CSV chunks', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n2,Bob\n',
        );

        const chunk = await source.nextChunk();

        expect(chunk?.chunkNumber).toBe(1n);

        expect(chunk?.recordCount).toBe(2);

        expect(chunk?.validCount).toBe(2);

        expect(chunk?.invalidCount).toBe(0);

        expect(chunk?.payloadBytes).toBe(10n);
    });

    it('should expose precise bigint positions', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n2,Bob\n',
        );

        const chunk = await source.nextChunk();

        expect(chunk?.records[0]?.position).toEqual({
            recordNumber: 1n,
            lineStart: 2n,
            lineEnd: 2n,
            byteOffset: 8n,
        });

        expect(chunk?.records[1]?.position).toEqual({
            recordNumber: 2n,
            lineStart: 3n,
            lineEnd: 3n,
            byteOffset: 16n,
        });
    });

    it('should preserve record order across chunks', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n2,Bob\n3,Carol\n',
            {
                chunkSize: 1,
            },
        );

        const first = await source.nextChunk();

        const second = await source.nextChunk();

        const third = await source.nextChunk();

        expect(first?.chunkNumber).toBe(1n);

        expect(second?.chunkNumber).toBe(2n);

        expect(third?.chunkNumber).toBe(3n);

        expect(first?.records[0]?.values)
            .toEqual(['1', 'Alice']);

        expect(second?.records[0]?.values)
            .toEqual(['2', 'Bob']);

        expect(third?.records[0]?.values)
            .toEqual(['3', 'Carol']);

        expect(await source.nextChunk()).toBeNull();
    });

    it('should preserve Unicode field values', async () => {

        const source = await openSource(
            'id,name\n1,José\n2,日本\n3,😀\n',
        );

        const chunk = await source.nextChunk();

        expect(
            chunk?.records.map(
                record => record.values[1],
            ),
        ).toEqual(['José', '日本', '😀']);
    });

    it('should return invalid records under ContinueOnError', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n2\n3,Carol\n',
            {
                errorPolicy:
                    CsvErrorPolicy.ContinueOnError,
            },
        );

        const chunk = await source.nextChunk();

        expect(chunk?.recordCount).toBe(3);

        expect(chunk?.validCount).toBe(2);

        expect(chunk?.invalidCount).toBe(1);

        expect(chunk?.records[1]?.valid).toBe(false);

        expect(chunk?.records[1]?.hasAnomalies)
            .toBe(true);

        expect(
            chunk?.records[1]?.anomalies.length,
        ).toBeGreaterThan(0);
    });

    // ========================================================
    // Statistics
    // ========================================================

    it('should return public session statistics', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n2,Bob\n3,Carol\n',
            {
                chunkSize: 2,
            },
        );

        while (await source.nextChunk() !== null) {
            // Consume all chunks.
        }

        const statistics = await source.statistics();

        expect(statistics.recordsRead).toBe(3n);

        expect(statistics.recordsDelivered).toBe(3n);

        expect(statistics.validRecords).toBe(3n);

        expect(statistics.invalidRecords).toBe(0n);

        expect(statistics.chunksDelivered).toBe(2n);

        expect(statistics.undeliveredRecords).toBe(0n);
    });

    // ========================================================
    // EOF
    // ========================================================

    it('should return null after reaching EOF', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n',
        );

        expect(await source.nextChunk()).not.toBeNull();

        expect(await source.nextChunk()).toBeNull();

        expect(await source.nextChunk()).toBeNull();
    });

    it('should transition to Completed after EOF', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n',
        );

        while (await source.nextChunk() !== null) {
            // Consume all chunks.
        }

        expect(await source.state())
            .toBe(CsvSessionState.Completed);
    });

    // ========================================================
    // Close
    // ========================================================

    it('should close the underlying native session', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n',
        );

        await source.close();

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should support repeated close calls', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n',
        );

        await source.close();

        await source.close();

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    it('should reject reads after closing', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n',
        );

        await source.close();

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvSessionClosedError,
        );
    });

    it('should preserve metadata after closing', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n',
        );

        await source.close();

        expect((await source.headers())?.names)
            .toEqual(['id', 'name']);

        expect(
            (await source.statistics()).recordsRead,
        ).toBe(0n);
    });

    // ========================================================
    // Cancellation
    // ========================================================

    it('should cancel an active source', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n2,Bob\n',
        );

        await source.cancel();

        expect(await source.state())
            .toBe(CsvSessionState.Cancelled);

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvCancelledError,
        );
    });

    it('should close a cancelled source', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n',
        );

        await source.cancel();

        await source.close();

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });

    // ========================================================
    // Concurrency
    // ========================================================

    it('should reject overlapping reads with typed errors', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n2,Bob\n',
            {
                chunkSize: 1,
            },
        );

        const results = await Promise.allSettled([
            source.nextChunk(),
            source.nextChunk(),
        ]);

        expect(results[0]?.status).toBe('fulfilled');

        expect(results[1]?.status).toBe('rejected');

        const rejected = results[1];

        if (rejected?.status !== 'rejected') {
            throw new Error(
                'Expected overlapping read rejection',
            );
        }

        expect(rejected.reason)
            .toBeInstanceOf(CsvSessionBusyError);

        expect(source.isBusy()).toBe(false);

        expect(await source.nextChunk()).not.toBeNull();
    });

    it('should support independent concurrent sources', async () => {

        const first = await openSource(
            'id,name\n1,Alice\n',
        );

        const second = await openSource(
            'id,name\n2,Bob\n',
        );

        const [firstChunk, secondChunk] =
            await Promise.all([
                first.nextChunk(),
                second.nextChunk(),
            ]);

        expect(firstChunk?.records[0]?.values)
            .toEqual(['1', 'Alice']);

        expect(secondChunk?.records[0]?.values)
            .toEqual(['2', 'Bob']);
    });

    // ========================================================
    // Native error decoding
    // ========================================================

    it('should decode native encoding errors', async () => {

        const path = await createFixture(
            Buffer.concat([
                Buffer.from([0xff, 0xfe]),
                Buffer.from(
                    'id,name\n1,Alice\n',
                    'utf16le',
                ),
            ]),
        );

        await expect(
            CsvSource.open(path, {
                encoding: CsvEncoding.Utf8,
            }),
        ).rejects.toBeInstanceOf(CsvEncodingError);
    });

    it('should decode FailFast record rejections', async () => {

        const source = await openSource(
            'id,name\n1,Alice\n2\n',
            {
                errorPolicy: CsvErrorPolicy.FailFast,
            },
        );

        await expect(
            source.nextChunk(),
        ).rejects.toBeInstanceOf(
            CsvRecordRejectedError,
        );

        expect(await source.state())
            .toBe(CsvSessionState.Failed);
    });

    it('should preserve the original native error cause', async () => {

        let captured: unknown;

        try {

            await CsvSource.open(
                join(directory, 'missing.csv'),
            );

        } catch (error) {

            captured = error;
        }

        expect(captured).toBeInstanceOf(CsvError);

        if (!(captured instanceof CsvError)) {
            throw new Error('Expected CsvError');
        }

        expect(captured.cause).toBeInstanceOf(Error);

        expect(captured.code)
            .toBe(CsvErrorCode.IoError);
    });
});

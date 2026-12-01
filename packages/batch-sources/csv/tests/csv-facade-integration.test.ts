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
    CsvCancelledError,
    CsvEncoding,
    CsvErrorPolicy,
    CsvRecordRejectedError,
    CsvSessionBusyError,
    CsvSessionState,
    CsvSource,
} from '../typescript/index.js';

describe('CSV public facade downstream integration', () => {
    let directory: string;
    let sources: CsvSource[];

    beforeEach(async () => {
        directory = await mkdtemp(
            join(tmpdir(), 'tyorm-csv-facade-'),
        );
        sources = [];
    });

    afterEach(async () => {
        await Promise.all(
            sources.map(source => source.close()),
        );
        sources = [];
        await rm(directory, {
            recursive: true,
            force: true,
        });
    });

    async function openFixture(
        name: string,
        content: string,
    ): Promise<CsvSource> {
        const path = join(directory, name);
        await writeFile(path, content, 'utf8');
        const source = await CsvSource.open(path);
        sources.push(source);
        return source;
    }

    it('waits for downstream processing before requesting the next chunk', async () => {
        const path = join(directory, 'backpressure.csv');
        await writeFile(
            path,
            'id,name\n1,Alice\n2,Bob\n',
            'utf8',
        );
        const source = await CsvSource.open(path, {
            chunkSize: 1,
        });
        sources.push(source);

        const iterator = source[Symbol.asyncIterator]();
        const first = await iterator.next();
        expect(first.done).toBe(false);

        await expect(source.nextChunk())
            .rejects.toBeInstanceOf(CsvSessionBusyError);

        await iterator.return?.();
        const remaining = await source.nextChunk();
        expect(remaining?.records[0]?.values)
            .toEqual(['2', 'Bob']);
    });

    it('propagates AbortSignal cancellation through iteration', async () => {
        const path = join(directory, 'cancel.csv');
        await writeFile(
            path,
            'id,name\n1,Alice\n2,Bob\n3,Carol\n',
            'utf8',
        );

        const controller = new AbortController();
        const source = await CsvSource.open(path, {
            chunkSize: 1,
            signal: controller.signal,
        });
        sources.push(source);

        controller.abort('Stop downstream ingestion');

        await expect(source.nextChunk())
            .rejects.toMatchObject({
                name: 'CsvCancelledError',
                cause: 'Stop downstream ingestion',
            });

        expect(await source.state())
            .toBe(CsvSessionState.Cancelled);
    });

    it('returns recoverable anomalies and typed statistics', async () => {
        await writeFile(
            join(directory, 'anomalies.csv'),
            'id,name\n1,Alice\n2\n3,Carol\n',
            'utf8',
        );
        const opened = await CsvSource.open(
            join(directory, 'anomalies.csv'),
            {
                errorPolicy: CsvErrorPolicy.ContinueOnError,
                chunkSize: 3,
            },
        );
        sources.push(opened);

        const chunk = await opened.nextChunk();
        expect(chunk?.recordCount).toBe(3);
        expect(chunk?.validCount).toBe(2);
        expect(chunk?.invalidCount).toBe(1);
        expect(chunk?.records[1]?.valid).toBe(false);
        expect(chunk?.records[1]?.hasAnomalies).toBe(true);

        const statistics = await opened.statistics();
        expect(statistics.validRecords).toBe(2n);
        expect(statistics.invalidRecords).toBe(1n);
        expect(statistics.recordsDelivered).toBe(3n);
    });

    it('rejects FailFast record errors with typed facade errors', async () => {
        const source = await openFixture(
            'fail-fast.csv',
            'id,name\n1,Alice\n2\n',
        );
        await source.close();

        const path = join(directory, 'fail-fast.csv');
        const opened = await CsvSource.open(path, {
            errorPolicy: CsvErrorPolicy.FailFast,
        });
        sources.push(opened);

        await expect(opened.nextChunk())
            .rejects.toBeInstanceOf(CsvRecordRejectedError);
        expect(await opened.state())
            .toBe(CsvSessionState.Failed);
    });

    it('keeps multiple public sessions isolated', async () => {
        const first = await openFixture(
            'first.csv',
            'id,name\n1,Alice\n',
        );
        const second = await openFixture(
            'second.csv',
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

        await Promise.all([
            first.close(),
            second.close(),
        ]);
    });

    it('preserves encoding options across the public boundary', async () => {
        const path = join(directory, 'utf8.csv');
        await writeFile(
            path,
            'id,name\n1,José\n',
            'utf8',
        );

        await using source = await CsvSource.open(path, {
            encoding: CsvEncoding.Utf8,
        });
        sources.push(source);

        const chunk = await source.nextChunk();
        expect(chunk?.records[0]?.values)
            .toEqual(['1', 'José']);
    });
});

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
    CsvSessionState,
    CsvSource,
    CsvTrim,
} from '../typescript/index.js';

describe('CSV consolidated public integration', () => {
    let directory: string;
    let source: CsvSource | undefined;

    beforeEach(async () => {
        directory = await mkdtemp(
            join(tmpdir(), 'tyorm-csv-consolidated-'),
        );
    });

    afterEach(async () => {
        await source?.close();
        source = undefined;
        await rm(directory, {
            recursive: true,
            force: true,
        });
    });

    it('reads headers, chunks, bigint statistics and closes through await using', async () => {
        const path = join(directory, 'customers.csv');
        await writeFile(
            path,
            'id,name\n1,Alice\n2,Bob\n',
            'utf8',
        );

        await using consumed = await CsvSource.open(path, {
            encoding: CsvEncoding.Utf8,
            trim: CsvTrim.All,
            errorPolicy: CsvErrorPolicy.ContinueOnError,
            chunkSize: 1,
        });
        source = consumed;

        const headers = await consumed.headers();
        expect(headers?.names).toEqual(['id', 'name']);

        let records = 0;
        let chunks = 0;
        for await (const chunk of consumed) {
            chunks++;
            records += chunk.recordCount;
            expect(chunk.payloadBytes).toBeGreaterThanOrEqual(0n);
        }

        expect(records).toBe(2);
        expect(chunks).toBe(2);

        const statistics = await consumed.statistics();
        expect(statistics.recordsRead).toBe(2n);
        expect(statistics.recordsDelivered).toBe(2n);
        expect(statistics.validRecords).toBe(2n);
        expect(statistics.chunksDelivered).toBe(2n);
        expect(await consumed.state())
            .toBe(CsvSessionState.Completed);
    });

    it('preserves already-aborted signal rejection before native open', async () => {
        const path = join(directory, 'customers.csv');
        await writeFile(path, 'id,name\n1,Alice\n', 'utf8');

        const controller = new AbortController();
        const reason = new Error('stop consolidated test');
        controller.abort(reason);

        await expect(CsvSource.open(path, {
            signal: controller.signal,
        })).rejects.toBeInstanceOf(CsvCancelledError);
    });

    it('coalesces repeated close and exposes the final closed state', async () => {
        const path = join(directory, 'customers.csv');
        await writeFile(path, 'id,name\n1,Alice\n', 'utf8');

        source = await CsvSource.open(path);

        const firstClose = source.close();
        const secondClose = source.close();

        expect(secondClose).toBe(firstClose);
        await firstClose;

        expect(await source.state())
            .toBe(CsvSessionState.Closed);
    });
});

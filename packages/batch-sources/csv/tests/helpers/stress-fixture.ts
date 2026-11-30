
import { createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// ============================================================
// Contracts
// ============================================================

export interface StressFixture {
    readonly path: string;
    readonly records: number;
    readonly bytes: number;
}

export interface StressFixtureOptions {
    readonly records: number;
    readonly invalidEvery?: number;
}

// ============================================================
// CSV generation
// ============================================================

function* generateRows(
    options: StressFixtureOptions,
): Generator<string> {
    yield 'id,code,name,email,status,amount\n';

    for (
        let index = 1;
        index <= options.records;
        index++
    ) {
        if (
            options.invalidEvery !== undefined
            && index % options.invalidEvery === 0
        ) {
            yield `${index},INVALID\n`;

            continue;
        }

        const code = `USER-${index}`;

        const name = `Customer ${index}`;

        const email =
            `customer${index}@example.com`;

        const status =
            index % 2 === 0
                ? 'ACTIVE'
                : 'INACTIVE';

        const amount =
            (index % 10_000).toFixed(2);

        yield [
            index,
            code,
            name,
            email,
            status,
            amount,
        ].join(',') + '\n';
    }
}

export async function createStressFixture(
    path: string,
    options: StressFixtureOptions,
): Promise<StressFixture> {
    if (
        !Number.isSafeInteger(options.records)
        || options.records < 0
    ) {
        throw new RangeError(
            'records must be a non-negative safe integer',
        );
    }

    if (
        options.invalidEvery !== undefined
        && (
            !Number.isSafeInteger(options.invalidEvery)
            || options.invalidEvery <= 0
        )
    ) {
        throw new RangeError(
            'invalidEvery must be a positive safe integer',
        );
    }

    await pipeline(
        Readable.from(
            generateRows(options),
            {
                objectMode: false,
            },
        ),
        createWriteStream(path, {
            encoding: 'utf8',
            highWaterMark: 64 * 1024,
        }),
    );

    const metadata = await stat(path);

    return {
        path,
        records: options.records,
        bytes: metadata.size,
    };
}

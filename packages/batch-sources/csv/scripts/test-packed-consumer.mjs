import {
    mkdtempSync,
    mkdirSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const packageDirectory = resolve(
    fileURLToPath(new URL('..', import.meta.url)),
);
const temporaryDirectory = mkdtempSync(
    join(tmpdir(), 'tyorm-batch-csv-'),
);
const npmCommand =
    process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(command, argumentsList, options = {}) {
    const result = spawnSync(command, argumentsList, {
        cwd: options.cwd ?? packageDirectory,
        encoding: 'utf8',
        env: options.env ?? process.env,
        shell:
            process.platform === 'win32'
            && options.shell === true,
    });

    if (result.status !== 0) {
        throw new Error(
            [
                `${command} ${argumentsList.join(' ')} failed`,
                `status: ${String(result.status)}`,
                `error: ${String(result.error ?? '')}`,
                result.stdout,
                result.stderr,
            ].join('\n'),
        );
    }

    return result.stdout;
}

try {
    const packOutput = run(
        npmCommand,
        ['pack', '--json', '--ignore-scripts', '--pack-destination', temporaryDirectory],
        { shell: true },
    );
    const packed = JSON.parse(packOutput);
    const tarball = packed[0];
    const tarballPath = join(
        temporaryDirectory,
        tarball.filename,
    );

    const forbidden = tarball.files
        .map(file => file.path)
        .filter(path =>
            path.startsWith('tests/')
            || path.startsWith('typescript/')
            || path.startsWith('src/')
            || path.startsWith('target/')
        );

    if (forbidden.length !== 0) {
        throw new Error(
            `Packed package contains excluded paths: ${forbidden.join(', ')}`,
        );
    }

    const consumerDirectory = join(
        temporaryDirectory,
        'consumer',
    );
    mkdirSync(consumerDirectory);
    writeFileSync(
        join(consumerDirectory, 'package.json'),
        JSON.stringify({
            private: true,
            type: 'module',
        }),
    );

    run(
        npmCommand,
        [
            'install',
            '--ignore-scripts',
            '--no-package-lock',
            '--no-save',
            tarballPath,
        ],
        { cwd: consumerDirectory, shell: true },
    );

    const csvPath = join(consumerDirectory, 'customers.csv');
    writeFileSync(
        csvPath,
        'id,name\n1,Alice\n2,Bob\n',
    );

    writeFileSync(
        join(consumerDirectory, 'consumer.mjs'),
        `
import {
    CsvEncoding,
    CsvErrorPolicy,
    CsvSource,
    CsvTrim,
} from '@tyorm/batch-csv';

await using source = await CsvSource.open('./customers.csv', {
    encoding: CsvEncoding.Utf8,
    trim: CsvTrim.All,
    errorPolicy: CsvErrorPolicy.ContinueOnError,
});

let records = 0;
for await (const chunk of source) {
    records += chunk.recordCount;
}
if (records !== 2) throw new Error('Packed consumer read mismatch');
const statistics = await source.statistics();
if (statistics.recordsDelivered !== 2n) {
    throw new Error('Packed consumer bigint mismatch');
}
`,
    );

    run(
        process.execPath,
        ['consumer.mjs'],
        { cwd: consumerDirectory },
    );

    const missingBindingPath = join(
        temporaryDirectory,
        'missing-native-binding.node',
    );
    const missingBinding = spawnSync(
        process.execPath,
        [
            '--input-type=module',
            '--eval',
            `await import('@tyorm/batch-csv')`,
        ],
        {
            cwd: consumerDirectory,
            encoding: 'utf8',
            env: {
                ...process.env,
                NAPI_RS_NATIVE_LIBRARY_PATH:
                    missingBindingPath,
            },
        },
    );
    if (missingBinding.status === 0) {
        throw new Error(
            'Missing native binding override unexpectedly loaded',
        );
    }
    const missingBindingOutput =
        `${missingBinding.stdout}\n${missingBinding.stderr}`;
    if (
        !missingBindingOutput.includes(
            missingBindingPath,
        )
        && !missingBindingOutput.includes(
            'Cannot find module',
        )
    ) {
        throw new Error(
            `Missing native binding diagnostic was unclear:\n${missingBindingOutput}`,
        );
    }

    writeFileSync(
        join(consumerDirectory, 'consumer.ts'),
        `
import { CsvSource, type CsvChunk } from '@tyorm/batch-csv';

const source = await CsvSource.open('./customers.csv');
const chunk: CsvChunk | null = await source.nextChunk();
if (chunk?.recordCount !== 2) {
    throw new Error('Typecheck consumer mismatch');
}
await source.close();
`,
    );

    const typescriptDirectory = resolve(
        packageDirectory,
        'node_modules/typescript',
    );
    const tscPath = join(
        typescriptDirectory,
        'bin/tsc',
    );
    run(
        process.execPath,
        [
            tscPath,
            '--noEmit',
            '--strict',
            '--target',
            'ES2022',
            '--lib',
            'ES2022,ESNext.Disposable,DOM,DOM.Iterable',
            '--module',
            'NodeNext',
            '--moduleResolution',
            'NodeNext',
            'consumer.ts',
        ],
        { cwd: consumerDirectory },
    );

    console.log(
        `Packed consumer passed: ${tarball.filename}`,
    );
} finally {
    rmSync(temporaryDirectory, {
        recursive: true,
        force: true,
    });
}

import {
    existsSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const packageDirectory = resolve(
    fileURLToPath(new URL('..', import.meta.url)),
);
const temporaryDirectory = mkdtempSync(
    join(tmpdir(), 'tyorm-batch-csv-release-'),
);
const npmCommand =
    process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(command, argumentsList, options = {}) {
    const result = spawnSync(command, argumentsList, {
        cwd: packageDirectory,
        encoding: 'utf8',
        env: process.env,
        shell:
            process.platform === 'win32'
            && options.shell === true,
    });

    if (result.status !== 0) {
        throw new Error(
            [
                `${command} ${argumentsList.join(' ')} failed`,
                result.stdout,
                result.stderr,
            ].join('\n'),
        );
    }

    return result.stdout;
}

try {
    const manifest = JSON.parse(
        readFileSync(
            join(packageDirectory, 'package.json'),
            'utf8',
        ),
    );

    if (manifest.name !== '@tyorm/batch-csv') {
        throw new Error('Unexpected package name');
    }
    if (manifest.license !== 'MIT') {
        throw new Error('MIT license metadata is missing');
    }
    if (manifest.engines?.node !== '>=24') {
        throw new Error('Node.js engine compatibility is missing');
    }
    if (manifest.exports?.['.']?.import !== './dist/index.js') {
        throw new Error('Public ESM export is missing');
    }
    if (manifest.exports?.['.']?.types !== './dist/index.d.ts') {
        throw new Error('Public declaration export is missing');
    }

    for (const requiredFile of [
        'README.md',
        'LICENSE',
        'dist/index.js',
        'dist/index.d.ts',
        'dist/package.json',
        'index.js',
        'index.d.ts',
    ]) {
        if (!existsSync(join(packageDirectory, requiredFile))) {
            throw new Error(
                `Required release artifact is missing: ${requiredFile}`,
            );
        }
    }

    const marker = JSON.parse(
        readFileSync(
            join(packageDirectory, 'dist/package.json'),
            'utf8',
        ),
    );
    if (marker.type !== 'module') {
        throw new Error('dist ESM marker is missing');
    }

    const nativeFiles = readdirSync(packageDirectory)
        .filter(name => name.endsWith('.node'));
    if (nativeFiles.length === 0) {
        throw new Error('No native addon artifact is present');
    }

    const packOutput = run(
        npmCommand,
        [
            'pack',
            '--json',
            '--ignore-scripts',
            '--pack-destination',
            temporaryDirectory,
        ],
        { shell: true },
    );
    const pack = JSON.parse(packOutput)[0];
    const forbiddenPrefixes = [
        'tests/',
        'typescript/',
        'src/',
        'target/',
        'scripts/',
        'node_modules/',
    ];
    const forbiddenNames = [
        '.env',
        '.pem',
        '.key',
        'Cargo.toml',
        'Cargo.lock',
        'tsconfig',
    ];

    for (const file of pack.files) {
        if (
            forbiddenPrefixes.some(prefix =>
                file.path.startsWith(prefix)
            )
            || forbiddenNames.some(fragment =>
                file.path.toLowerCase().includes(fragment)
            )
        ) {
            throw new Error(
                `Forbidden artifact in package: ${file.path}`,
            );
        }
    }

    const filePaths = pack.files.map(file => file.path);
    if (
        !filePaths.includes('README.md')
        || !filePaths.includes('LICENSE')
        || !filePaths.includes('dist/package.json')
        || !filePaths.includes('index.js')
        || !filePaths.includes('index.d.ts')
    ) {
        throw new Error(
            'Required package metadata or entry artifact is missing',
        );
    }
    if (!filePaths.some(path => path.endsWith('.node'))) {
        throw new Error('Native addon is missing from the tarball');
    }

    console.log(
        `Release readiness passed: ${pack.filename}, ${pack.entryCount} entries`,
    );
} finally {
    rmSync(temporaryDirectory, {
        recursive: true,
        force: true,
    });
}

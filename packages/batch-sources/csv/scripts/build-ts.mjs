import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const packageDirectory = resolve(
    fileURLToPath(new URL('..', import.meta.url)),
);
const tscPath = resolve(
    packageDirectory,
    'node_modules/typescript/bin/tsc',
);
const result = spawnSync(
    process.execPath,
    [tscPath, '--project', 'tsconfig.json'],
    {
        cwd: packageDirectory,
        encoding: 'utf8',
    },
);

if (result.status !== 0) {
    throw new Error(
        [
            result.stdout,
            result.stderr,
        ].join('\n'),
    );
}

const distDirectory = resolve(packageDirectory, 'dist');
mkdirSync(distDirectory, { recursive: true });
writeFileSync(
    resolve(distDirectory, 'package.json'),
    '{\n  "type": "module"\n}\n',
);

import {
    existsSync,
    readFileSync,
} from 'node:fs';
import { join } from 'node:path';

import {
    describe,
    expect,
    it,
} from 'vitest';

const packageDirectory =
    join(import.meta.dirname, '..');

describe('CSV release readiness metadata', () => {
    it('declares public ESM and Node.js compatibility', () => {
        const manifest = JSON.parse(
            readFileSync(
                join(packageDirectory, 'package.json'),
                'utf8',
            ),
        ) as {
            readonly license: string;
            readonly engines: {
                readonly node: string;
            };
            readonly exports: {
                readonly '.': {
                    readonly types: string;
                    readonly import: string;
                };
            };
            readonly publishConfig: {
                readonly access: string;
            };
        };

        expect(manifest.license).toBe('MIT');
        expect(manifest.engines.node).toBe('>=24');
        expect(manifest.publishConfig.access).toBe('public');
        expect(manifest.exports['.']).toEqual({
            types: './dist/index.d.ts',
            import: './dist/index.js',
        });
    });

    it('ships package and license documentation', () => {
        expect(existsSync(
            join(packageDirectory, 'README.md'),
        ))
            .toBe(true);
        expect(existsSync(
            join(packageDirectory, 'LICENSE'),
        ))
            .toBe(true);
    });

    it('does not define a publish script', () => {
        const manifest = JSON.parse(
            readFileSync(
                join(packageDirectory, 'package.json'),
                'utf8',
            ),
        ) as {
            readonly scripts: Readonly<Record<string, string>>;
        };

        expect(manifest.scripts.publish).toBeUndefined();
    });
});

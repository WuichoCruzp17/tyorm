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

describe('CSV package exports', () => {

    it('publishes an explicit ESM public entry', () => {
        const manifest = JSON.parse(
            readFileSync(
                join(packageDirectory, 'package.json'),
                'utf8',
            ),
        ) as {
            readonly main: string;
            readonly module: string;
            readonly types: string;
            readonly exports: {
                readonly '.': {
                    readonly types: string;
                    readonly import: string;
                };
            };
        };

        expect(manifest.main)
            .toBe('./dist/index.js');
        expect(manifest.module)
            .toBe('./dist/index.js');
        expect(manifest.types)
            .toBe('./dist/index.d.ts');
        expect(manifest.exports['.'])
            .toEqual({
                types: './dist/index.d.ts',
                import: './dist/index.js',
            });
    });

    it('contains an ESM facade marker and declarations', () => {
        expect(existsSync(
            join(packageDirectory, 'dist/package.json'),
        ))
            .toBe(true);
        expect(existsSync(
            join(packageDirectory, 'dist/index.js'),
        ))
            .toBe(true);
        expect(existsSync(
            join(packageDirectory, 'dist/index.d.ts'),
        ))
            .toBe(true);

        const marker = JSON.parse(
            readFileSync(
                join(
                    packageDirectory,
                    'dist/package.json',
                ),
                'utf8',
            ),
        ) as { readonly type: string };

        expect(marker.type).toBe('module');
    });

    it('keeps the NAPI loader private behind the public barrel', () => {
        const manifest = JSON.parse(
            readFileSync(
                join(packageDirectory, 'package.json'),
                'utf8',
            ),
        ) as {
            readonly exports: Readonly<Record<string, unknown>>;
        };

        expect(Object.keys(manifest.exports))
            .toEqual(['.']);
    });
});

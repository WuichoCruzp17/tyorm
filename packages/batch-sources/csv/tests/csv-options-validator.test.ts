
import {
    describe,
    expect,
    it,
} from 'vitest';

import {
    CSV_READER_DEFAULTS,
    CsvEncoding,
    CsvTrim,
    CsvErrorPolicy,
    CsvOptionsValidator,
    CsvOptionValidationError,
    type CsvReaderOptions,
} from '../typescript/index.js';

const U32_MAX = 0xffff_ffff;

const numericFields = [
    'chunkSize',
    'maxColumns',
    'maxFieldBytes',
    'maxRecordBytes',
    'maxChunkBytes',
] as const satisfies readonly (keyof CsvReaderOptions)[];

const characterFields = [
    'delimiter',
    'quote',
    'escape',
] as const;

const booleanFields = [
    'doubleQuote',
    'hasHeaders',
] as const;

/**
 * Intentionally bypasses compile-time checks
 * to simulate untyped JavaScript input.
 */
function unsafeOptions(
    options: unknown,
): CsvReaderOptions {
    return options as CsvReaderOptions;
}

function expectInvalidOption(
    options: unknown,
    field: string,
): void {

    let captured: unknown;

    try {
        CsvOptionsValidator.resolve(
            unsafeOptions(options),
        );
    } catch (error) {
        captured = error;
    }

    expect(captured)
        .toBeInstanceOf(CsvOptionValidationError);

    if (
        !(captured instanceof CsvOptionValidationError)
    ) {
        throw new Error(
            'Expected CsvOptionValidationError',
        );
    }

    expect(captured.code)
        .toBe('CSV_INVALID_OPTION');

    expect(captured.field)
        .toBe(field);

    expect(captured.reason.length)
        .toBeGreaterThan(0);
}

// ============================================================
// Defaults
// ============================================================

describe('CsvOptionsValidator defaults', () => {

    it('should resolve omitted options', () => {
        expect(CsvOptionsValidator.resolve())
            .toEqual(CSV_READER_DEFAULTS);
    });

    it('should resolve empty options', () => {
        expect(CsvOptionsValidator.resolve({}))
            .toEqual(CSV_READER_DEFAULTS);
    });

    it('should preserve explicit option values', () => {
        const options = CsvOptionsValidator.resolve({
            delimiter: ';',
            encoding: CsvEncoding.Auto,
            trim: CsvTrim.All,
            errorPolicy: CsvErrorPolicy.FailFast,
            chunkSize: 5000,
        });

        expect(options.delimiter).toBe(';');
        expect(options.encoding).toBe('Auto');
        expect(options.trim).toBe('All');
        expect(options.errorPolicy).toBe('FailFast');
        expect(options.chunkSize).toBe(5000);
        expect(options.maxColumns).toBe(1024);
    });

    it('should preserve false boolean values', () => {
        const options = CsvOptionsValidator.resolve({
            doubleQuote: false,
            hasHeaders: false,
        });

        expect(options.doubleQuote).toBe(false);
        expect(options.hasHeaders).toBe(false);
    });

    it('should apply defaults to undefined values', () => {
        const options = CsvOptionsValidator.resolve(
            unsafeOptions({
                chunkSize: undefined,
                delimiter: undefined,
            }),
        );

        expect(options.chunkSize).toBe(1000);
        expect(options.delimiter).toBe(',');
    });

    it('should omit an unspecified escape character', () => {
        const options = CsvOptionsValidator.resolve();

        expect(options.escape).toBeUndefined();
        expect(options).not.toHaveProperty('escape');
    });

    it('should preserve an explicit escape character', () => {
        const options = CsvOptionsValidator.resolve({
            escape: '\\',
        });

        expect(options.escape).toBe('\\');
    });

    it('should expose frozen defaults', () => {
        expect(Object.isFrozen(CSV_READER_DEFAULTS))
            .toBe(true);
    });

    it('should return frozen resolved options', () => {
        expect(
            Object.isFrozen(
                CsvOptionsValidator.resolve(),
            ),
        ).toBe(true);
    });

    it('should not modify the original options', () => {
        const input = {
            chunkSize: 5000,
        };

        const resolved =
            CsvOptionsValidator.resolve(input);

        expect(input).toEqual({
            chunkSize: 5000,
        });

        expect(resolved).not.toBe(input);
    });

    it('should return independent configurations', () => {
        const first = CsvOptionsValidator.resolve();
        const second = CsvOptionsValidator.resolve();

        expect(first).not.toBe(second);
        expect(first).toEqual(second);
    });
});

// ============================================================
// Configuration object
// ============================================================

describe('CsvOptionsValidator configuration object', () => {

    it.each([
        null,
        true,
        false,
        123,
        'invalid',
        [],
        new Date(),
        new Map(),
        () => ({}),
    ])('should reject invalid configuration: %s', value => {
        expectInvalidOption(value, 'options');
    });

    it('should accept a null-prototype object', () => {
        const options = Object.assign(
            Object.create(null),
            { chunkSize: 2000 },
        ) as CsvReaderOptions;

        expect(
            CsvOptionsValidator.resolve(options).chunkSize,
        ).toBe(2000);
    });
});

// ============================================================
// ASCII characters
// ============================================================

describe.each(characterFields)(
    'CsvOptionsValidator character: %s',
    field => {

        it.each([
            '',
            'ab',
            'é',
            'ñ',
            '中',
            '😀',
            '\0',
            '\n',
            '\r',
            123,
            true,
            null,
            {},
            [],
        ])('should reject invalid value: %s', value => {
            expectInvalidOption(
                { [field]: value },
                field,
            );
        });

        it.each([
            ';',
            '|',
            '\t',
            '\\',
        ])('should accept ASCII value: %s', value => {

            const options = CsvOptionsValidator.resolve({
                [field]: value,
            });

            expect(options[field]).toBe(value);
        });
    },
);

// ============================================================
// Character relationships
// ============================================================

describe('CsvOptionsValidator character relationships', () => {

    it('should reject identical delimiter and quote', () => {
        expectInvalidOption({
            delimiter: ';',
            quote: ';',
        }, 'quote');
    });

    it('should reject identical delimiter and escape', () => {
        expectInvalidOption({
            delimiter: ';',
            escape: ';',
        }, 'escape');
    });

    it('should reject identical quote and escape', () => {
        expectInvalidOption({
            quote: '"',
            escape: '"',
        }, 'escape');
    });

    it('should accept three distinct characters', () => {
        const options = CsvOptionsValidator.resolve({
            delimiter: ';',
            quote: '"',
            escape: '\\',
        });

        expect(options.delimiter).toBe(';');
        expect(options.quote).toBe('"');
        expect(options.escape).toBe('\\');
    });
});

// ============================================================
// Boolean values
// ============================================================

describe.each(booleanFields)(
    'CsvOptionsValidator boolean: %s',
    field => {

        it.each([
            'true',
            'false',
            0,
            1,
            null,
            {},
            [],
        ])('should reject non-boolean value: %s', value => {
            expectInvalidOption(
                { [field]: value },
                field,
            );
        });

        it.each([true, false])(
            'should accept boolean value: %s',
            value => {
                const options =
                    CsvOptionsValidator.resolve({
                        [field]: value,
                    });

                expect(options[field]).toBe(value);
            },
        );
    },
);

// ============================================================
// Enum values
// ============================================================

describe('CsvOptionsValidator enum values', () => {

    it.each(Object.values(CsvEncoding))(
        'should accept encoding: %s',
        encoding => {
            expect(
                CsvOptionsValidator.resolve({
                    encoding,
                }).encoding,
            ).toBe(encoding);
        },
    );

    it.each(Object.values(CsvTrim))(
        'should accept trim: %s',
        trim => {
            expect(
                CsvOptionsValidator.resolve({
                    trim,
                }).trim,
            ).toBe(trim);
        },
    );

    it.each(Object.values(CsvErrorPolicy))(
        'should accept error policy: %s',
        errorPolicy => {
            expect(
                CsvOptionsValidator.resolve({
                    errorPolicy,
                }).errorPolicy,
            ).toBe(errorPolicy);
        },
    );

    it.each([
        'utf8',
        'UTF-8',
        'Utf32',
        'Latin1',
        '',
        null,
        123,
        {},
    ])('should reject invalid encoding: %s', encoding => {
        expectInvalidOption({ encoding }, 'encoding');
    });

    it.each([
        'all',
        'ALL',
        'Invalid',
        '',
        null,
        123,
        {},
    ])('should reject invalid trim: %s', trim => {
        expectInvalidOption({ trim }, 'trim');
    });

    it.each([
        'failfast',
        'Ignore',
        'Skip',
        '',
        null,
        123,
        {},
    ])('should reject invalid error policy: %s', errorPolicy => {
        expectInvalidOption(
            { errorPolicy },
            'errorPolicy',
        );
    });
});

// ============================================================
// Numeric validation
// ============================================================

describe.each(numericFields)(
    'CsvOptionsValidator numeric: %s',
    field => {

        it.each([
            0,
            -1,
            -1000,
            0.5,
            1.5,
            Number.NaN,
            Number.POSITIVE_INFINITY,
            Number.NEGATIVE_INFINITY,
            U32_MAX + 1,
            Number.MAX_SAFE_INTEGER,
            '1000',
            1000n,
            null,
            true,
            {},
            [],
        ])('should reject invalid numeric value: %s', value => {
            expectInvalidOption(
                { [field]: value },
                field,
            );
        });
    },
);

// ============================================================
// Numeric boundaries
// ============================================================

describe('CsvOptionsValidator numeric boundaries', () => {

    it('should accept minimum numeric limits', () => {
        const options = CsvOptionsValidator.resolve({
            chunkSize: 1,
            maxColumns: 1,
            maxFieldBytes: 1,
            maxRecordBytes: 1,
            maxChunkBytes: 1,
        });

        for (const field of numericFields) {
            expect(options[field]).toBe(1);
        }
    });

    it('should accept maximum u32 limits', () => {
        const options = CsvOptionsValidator.resolve({
            chunkSize: U32_MAX,
            maxColumns: U32_MAX,
            maxFieldBytes: U32_MAX,
            maxRecordBytes: U32_MAX,
            maxChunkBytes: U32_MAX,
        });

        for (const field of numericFields) {
            expect(options[field]).toBe(U32_MAX);
        }
    });
});

// ============================================================
// Resource relationships
// ============================================================

describe('CsvOptionsValidator resource relationships', () => {

    it('should reject a field larger than a record', () => {
        expectInvalidOption({
            maxFieldBytes: 200,
            maxRecordBytes: 100,
            maxChunkBytes: 1000,
        }, 'maxFieldBytes');
    });

    it('should reject a record larger than a chunk', () => {
        expectInvalidOption({
            maxFieldBytes: 100,
            maxRecordBytes: 1000,
            maxChunkBytes: 500,
        }, 'maxRecordBytes');
    });

    it('should validate relationships against defaults', () => {
        expectInvalidOption({
            maxRecordBytes: 100,
        }, 'maxFieldBytes');
    });

    it('should accept equal resource limits', () => {
        const options = CsvOptionsValidator.resolve({
            maxFieldBytes: 100,
            maxRecordBytes: 100,
            maxChunkBytes: 100,
        });

        expect(options.maxFieldBytes).toBe(100);
        expect(options.maxRecordBytes).toBe(100);
        expect(options.maxChunkBytes).toBe(100);
    });

    it('should accept increasing resource limits', () => {
        const options = CsvOptionsValidator.resolve({
            maxFieldBytes: 100,
            maxRecordBytes: 1000,
            maxChunkBytes: 10000,
        });

        expect(options.maxFieldBytes).toBe(100);
        expect(options.maxRecordBytes).toBe(1000);
        expect(options.maxChunkBytes).toBe(10000);
    });
});

// ============================================================
// Native boundary preparation
// ============================================================

describe('CsvOptionsValidator native boundary', () => {

    it('should not forward unknown properties', () => {
        const options = CsvOptionsValidator.resolve(
            unsafeOptions({
                chunkSize: 2000,
                unknownProperty: 'ignored',
            }),
        );

        expect(options.chunkSize).toBe(2000);

        expect(options)
            .not.toHaveProperty('unknownProperty');
    });

    it('should not forward AbortSignal to Rust', () => {
        const controller = new AbortController();

        const options = CsvOptionsValidator.resolve(
            unsafeOptions({
                chunkSize: 2000,
                signal: controller.signal,
            }),
        );

        expect(options)
            .not.toHaveProperty('signal');
    });

    it('should validate valid options without returning data', () => {
        expect(
            CsvOptionsValidator.validate({
                chunkSize: 1000,
            }),
        ).toBeUndefined();
    });

    it('should throw when validate receives invalid options', () => {
        expect(() => {
            CsvOptionsValidator.validate({
                chunkSize: -1,
            });
        }).toThrow(CsvOptionValidationError);
    });
});

// ============================================================
// Error contract
// ============================================================

describe('CsvOptionValidationError', () => {

    it('should expose a structured error', () => {
        const error = new CsvOptionValidationError(
            'chunkSize',
            'Expected a positive integer',
        );

        expect(error).toBeInstanceOf(Error);

        expect(error.name)
            .toBe('CsvOptionValidationError');

        expect(error.code)
            .toBe('CSV_INVALID_OPTION');

        expect(error.field)
            .toBe('chunkSize');

        expect(error.reason)
            .toBe('Expected a positive integer');

        expect(error.message)
            .toContain('chunkSize');
    });
});

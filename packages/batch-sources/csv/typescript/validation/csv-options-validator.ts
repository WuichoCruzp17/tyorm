
import {
    CSV_READER_DEFAULTS,
    CsvEncoding,
    CsvTrim,
    CsvErrorPolicy,
    type CsvReaderOptions,
    type ResolvedCsvReaderOptions,
} from '../contracts/index.js';

import {
    CSV_U32_MAX,
    CSV_POSITIVE_INTEGER_MIN,
    CSV_ASCII_MAX,
} from './csv-validation-limits.js';

import {
    CsvOptionValidationError,
} from './csv-option-validation-error.js';

/**
 * Validates and resolves CSV reader options before
 * crossing the native NAPI-RS boundary.
 */
export class CsvOptionsValidator {

    /**
     * Validates user-provided options and applies
     * the default configuration.
     */
    public static resolve(
        options: CsvReaderOptions = {},
    ): ResolvedCsvReaderOptions {

        this.validateOptionsObject(options);

        const resolved: ResolvedCsvReaderOptions = {
            delimiter: this.resolveValue(
                options.delimiter,
                CSV_READER_DEFAULTS.delimiter,
            ),

            quote: this.resolveValue(
                options.quote,
                CSV_READER_DEFAULTS.quote,
            ),

            doubleQuote: this.resolveValue(
                options.doubleQuote,
                CSV_READER_DEFAULTS.doubleQuote,
            ),

            hasHeaders: this.resolveValue(
                options.hasHeaders,
                CSV_READER_DEFAULTS.hasHeaders,
            ),

            encoding: this.resolveValue(
                options.encoding,
                CSV_READER_DEFAULTS.encoding,
            ),

            trim: this.resolveValue(
                options.trim,
                CSV_READER_DEFAULTS.trim,
            ),

            errorPolicy: this.resolveValue(
                options.errorPolicy,
                CSV_READER_DEFAULTS.errorPolicy,
            ),

            chunkSize: this.resolveValue(
                options.chunkSize,
                CSV_READER_DEFAULTS.chunkSize,
            ),

            maxColumns: this.resolveValue(
                options.maxColumns,
                CSV_READER_DEFAULTS.maxColumns,
            ),

            maxFieldBytes: this.resolveValue(
                options.maxFieldBytes,
                CSV_READER_DEFAULTS.maxFieldBytes,
            ),

            maxRecordBytes: this.resolveValue(
                options.maxRecordBytes,
                CSV_READER_DEFAULTS.maxRecordBytes,
            ),

            maxChunkBytes: this.resolveValue(
                options.maxChunkBytes,
                CSV_READER_DEFAULTS.maxChunkBytes,
            ),

            ...(options.escape !== undefined
                ? { escape: options.escape }
                : {}),
        };

        this.validateResolvedOptions(resolved);

        return Object.freeze(resolved);
    }

    /**
     * Validates options without returning
     * the resolved configuration.
     */
    public static validate(
        options: CsvReaderOptions = {},
    ): void {
        this.resolve(options);
    }

    private static resolveValue<T>(
        value: T | undefined,
        defaultValue: T,
    ): T {
        return value === undefined
            ? defaultValue
            : value;
    }

    private static validateOptionsObject(
        options: unknown,
    ): void {

        if (
            typeof options !== 'object'
            || options === null
            || Array.isArray(options)
        ) {
            throw new CsvOptionValidationError(
                'options',
                'Expected a configuration object',
            );
        }

        const prototype = Object.getPrototypeOf(options);

        if (
            prototype !== Object.prototype
            && prototype !== null
        ) {
            throw new CsvOptionValidationError(
                'options',
                'Expected a plain configuration object',
            );
        }
    }

    private static validateResolvedOptions(
        options: ResolvedCsvReaderOptions,
    ): void {

        this.validateAsciiCharacter(
            'delimiter',
            options.delimiter,
        );

        this.validateAsciiCharacter(
            'quote',
            options.quote,
        );

        if (options.escape !== undefined) {
            this.validateAsciiCharacter(
                'escape',
                options.escape,
            );
        }

        this.validateBoolean(
            'doubleQuote',
            options.doubleQuote,
        );

        this.validateBoolean(
            'hasHeaders',
            options.hasHeaders,
        );

        this.validateEnumValue(
            'encoding',
            options.encoding,
            Object.values(CsvEncoding),
        );

        this.validateEnumValue(
            'trim',
            options.trim,
            Object.values(CsvTrim),
        );

        this.validateEnumValue(
            'errorPolicy',
            options.errorPolicy,
            Object.values(CsvErrorPolicy),
        );

        this.validatePositiveU32(
            'chunkSize',
            options.chunkSize,
        );

        this.validatePositiveU32(
            'maxColumns',
            options.maxColumns,
        );

        this.validatePositiveU32(
            'maxFieldBytes',
            options.maxFieldBytes,
        );

        this.validatePositiveU32(
            'maxRecordBytes',
            options.maxRecordBytes,
        );

        this.validatePositiveU32(
            'maxChunkBytes',
            options.maxChunkBytes,
        );

        this.validateCharacterRelationships(options);

        this.validateResourceRelationships(options);
    }

    private static validateAsciiCharacter(
        field: string,
        value: unknown,
    ): void {

        if (
            typeof value !== 'string'
            || value.length !== 1
        ) {
            throw new CsvOptionValidationError(
                field,
                'Expected a single ASCII character',
            );
        }

        const code = value.charCodeAt(0);

        if (code > CSV_ASCII_MAX) {
            throw new CsvOptionValidationError(
                field,
                'Non-ASCII characters are not supported',
            );
        }

        if (
            code === 0x00
            || code === 0x0a
            || code === 0x0d
        ) {
            throw new CsvOptionValidationError(
                field,
                'NUL, LF and CR are not allowed',
            );
        }
    }

    private static validateBoolean(
        field: string,
        value: unknown,
    ): void {

        if (typeof value !== 'boolean') {
            throw new CsvOptionValidationError(
                field,
                'Expected a boolean value',
            );
        }
    }

    private static validateEnumValue(
        field: string,
        value: unknown,
        allowedValues: readonly string[],
    ): void {

        if (
            typeof value !== 'string'
            || !allowedValues.includes(value)
        ) {
            throw new CsvOptionValidationError(
                field,
                `Expected one of: ${allowedValues.join(', ')}`,
            );
        }
    }

    private static validatePositiveU32(
        field: string,
        value: unknown,
    ): void {

        if (
            typeof value !== 'number'
            || !Number.isInteger(value)
            || value < CSV_POSITIVE_INTEGER_MIN
            || value > CSV_U32_MAX
        ) {
            throw new CsvOptionValidationError(
                field,
                `Expected an integer between 1 and ${CSV_U32_MAX}`,
            );
        }
    }

    private static validateCharacterRelationships(
        options: ResolvedCsvReaderOptions,
    ): void {

        if (options.delimiter === options.quote) {
            throw new CsvOptionValidationError(
                'quote',
                'Quote must differ from delimiter',
            );
        }

        if (options.escape === undefined) {
            return;
        }

        if (options.escape === options.delimiter) {
            throw new CsvOptionValidationError(
                'escape',
                'Escape must differ from delimiter',
            );
        }

        if (options.escape === options.quote) {
            throw new CsvOptionValidationError(
                'escape',
                'Escape must differ from quote',
            );
        }
    }

    private static validateResourceRelationships(
        options: ResolvedCsvReaderOptions,
    ): void {

        if (
            options.maxFieldBytes
            > options.maxRecordBytes
        ) {
            throw new CsvOptionValidationError(
                'maxFieldBytes',
                'Must not exceed maxRecordBytes',
            );
        }

        if (
            options.maxRecordBytes
            > options.maxChunkBytes
        ) {
            throw new CsvOptionValidationError(
                'maxRecordBytes',
                'Must not exceed maxChunkBytes',
            );
        }
    }
}

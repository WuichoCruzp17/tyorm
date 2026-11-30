
import {
    describe,
    expect,
    it,
} from 'vitest';

import {
    CsvError,
    CsvErrorCode,
    CsvOptionValidationError,
    CsvIoError,
    CsvParserError,
    CsvEncodingError,
    CsvInvalidHeadersError,
    CsvResourceLimitError,
    CsvRecordRejectedError,
    CsvSessionClosedError,
    CsvSessionBusyError,
    CsvCancelledError,
    CsvInternalError,
    CsvUnknownNativeError,
    CsvProtocolError,
} from '../typescript/index.js';

import {
    NativeCsvErrorDecoder,
} from '../typescript/errors/native-csv-error-decoder.js';

import {
    CSV_ERROR_PREFIX,
    CSV_ERROR_PROTOCOL_VERSION,
} from '../typescript/errors/native-csv-error-protocol.js';

function nativeError(
    overrides: Record<string, unknown> = {},
): Error {

    const payload = {
        version: CSV_ERROR_PROTOCOL_VERSION,
        code: CsvErrorCode.InternalError,
        message: 'Native CSV failure',
        details: {},
        ...overrides,
    };

    return new Error(
        CSV_ERROR_PREFIX + JSON.stringify(payload),
    );
}

// ============================================================
// Native error mapping
// ============================================================

describe('NativeCsvErrorDecoder error mapping', () => {

    const cases = [
        [
            CsvErrorCode.InvalidOption,
            CsvOptionValidationError,
        ],
        [
            CsvErrorCode.IoError,
            CsvIoError,
        ],
        [
            CsvErrorCode.ParserError,
            CsvParserError,
        ],
        [
            CsvErrorCode.UnsupportedEncoding,
            CsvEncodingError,
        ],
        [
            CsvErrorCode.InvalidEncoding,
            CsvEncodingError,
        ],
        [
            CsvErrorCode.EncodingMismatch,
            CsvEncodingError,
        ],
        [
            CsvErrorCode.InvalidHeaders,
            CsvInvalidHeadersError,
        ],
        [
            CsvErrorCode.ResourceLimitExceeded,
            CsvResourceLimitError,
        ],
        [
            CsvErrorCode.RecordRejected,
            CsvRecordRejectedError,
        ],
        [
            CsvErrorCode.SessionClosed,
            CsvSessionClosedError,
        ],
        [
            CsvErrorCode.SessionBusy,
            CsvSessionBusyError,
        ],
        [
            CsvErrorCode.Cancelled,
            CsvCancelledError,
        ],
        [
            CsvErrorCode.InternalError,
            CsvInternalError,
        ],
    ] as const;

    it.each(cases)(
        'should decode native error code: %s',
        (code, constructor) => {

            const original = nativeError({
                code,
            });

            const error =
                NativeCsvErrorDecoder.decode(original);

            expect(error).toBeInstanceOf(CsvError);

            expect(error).toBeInstanceOf(constructor);

            expect(error.code).toBe(code);

            expect(error.message)
                .toBe('Native CSV failure');

            expect(error.cause).toBe(original);
        },
    );

    it('should return previously decoded errors unchanged', () => {

        const original =
            new CsvCancelledError();

        expect(
            NativeCsvErrorDecoder.decode(original),
        ).toBe(original);
    });

    it('should preserve native validation details', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                code: CsvErrorCode.InvalidOption,
                details: {
                    field: 'chunk_size',
                    reason: 'Expected positive integer',
                },
            }),
        );

        expect(error)
            .toBeInstanceOf(CsvOptionValidationError);

        if (
            !(error instanceof CsvOptionValidationError)
        ) {
            throw new Error('Unexpected error type');
        }

        expect(error.field).toBe('chunk_size');

        expect(error.reason)
            .toBe('Expected positive integer');
    });
});

// ============================================================
// Record positions
// ============================================================

describe('NativeCsvErrorDecoder positions', () => {

    it('should convert decimal strings to bigint', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                code: CsvErrorCode.RecordRejected,
                position: {
                    recordNumber: '15001',
                    lineStart: '15002',
                    lineEnd: '15003',
                    byteOffset: '954321',
                },
            }),
        );

        expect(error.position).toEqual({
            recordNumber: 15001n,
            lineStart: 15002n,
            lineEnd: 15003n,
            byteOffset: 954321n,
        });
    });

    it('should preserve full u64 precision', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                position: {
                    recordNumber: '9007199254740993',
                    lineStart: '9007199254740994',
                    lineEnd: '9007199254740994',
                    byteOffset: '18446744073709551615',
                },
            }),
        );

        expect(error.position?.recordNumber)
            .toBe(9007199254740993n);

        expect(error.position?.byteOffset)
            .toBe(18446744073709551615n);
    });

    it('should support zero byte offsets', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                position: {
                    recordNumber: '1',
                    lineStart: '1',
                    lineEnd: '1',
                    byteOffset: '0',
                },
            }),
        );

        expect(error.position?.byteOffset).toBe(0n);
    });

    it('should support errors without positions', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError(),
        );

        expect(error.position).toBeUndefined();
    });

    it.each([
        '-1',
        '1.5',
        '1e10',
        '',
        'NaN',
        'Infinity',
        '01',
        ' 1',
        '1 ',
        '18446744073709551616',
        '999999999999999999999999999999',
        100,
        null,
        {},
    ])('should reject invalid offsets: %s', byteOffset => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                position: {
                    recordNumber: '1',
                    lineStart: '2',
                    lineEnd: '2',
                    byteOffset,
                },
            }),
        );

        expect(error).toBeInstanceOf(CsvProtocolError);
    });

    it('should reject zero-based record numbers', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                position: {
                    recordNumber: '0',
                    lineStart: '1',
                    lineEnd: '1',
                    byteOffset: '0',
                },
            }),
        );

        expect(error).toBeInstanceOf(CsvProtocolError);
    });

    it('should reject zero-based line numbers', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                position: {
                    recordNumber: '1',
                    lineStart: '0',
                    lineEnd: '1',
                    byteOffset: '0',
                },
            }),
        );

        expect(error).toBeInstanceOf(CsvProtocolError);
    });

    it('should reject inverted line ranges', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                position: {
                    recordNumber: '1',
                    lineStart: '10',
                    lineEnd: '9',
                    byteOffset: '0',
                },
            }),
        );

        expect(error).toBeInstanceOf(CsvProtocolError);
    });
});

// ============================================================
// Structured details
// ============================================================

describe('NativeCsvErrorDecoder details', () => {

    it('should decode resource limits', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                code: CsvErrorCode.ResourceLimitExceeded,
                details: {
                    resource: 'record_bytes',
                    limit: '8388608',
                    actual: '9000000',
                },
            }),
        );

        expect(error)
            .toBeInstanceOf(CsvResourceLimitError);

        expect(error.details).toEqual({
            resource: 'record_bytes',
            limit: 8388608n,
            actual: 9000000n,
        });
    });

    it('should decode encoding mismatch details', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                code: CsvErrorCode.EncodingMismatch,
                details: {
                    requestedEncoding: 'Utf8',
                    detectedEncoding: 'Utf16Le',
                },
            }),
        );

        expect(error).toBeInstanceOf(CsvEncodingError);

        expect(error.details.requestedEncoding)
            .toBe('Utf8');

        expect(error.details.detectedEncoding)
            .toBe('Utf16Le');
    });

    it('should decode invalid encoding offsets', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                code: CsvErrorCode.InvalidEncoding,
                details: {
                    byteOffset: '1024',
                },
            }),
        );

        expect(error.details.byteOffset).toBe(1024n);
    });

    it('should preserve IO diagnostics', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                code: CsvErrorCode.IoError,
                details: {
                    ioKind: 'NotFound',
                    osErrorCode: 2,
                },
            }),
        );

        expect(error).toBeInstanceOf(CsvIoError);

        expect(error.details.ioKind)
            .toBe('NotFound');

        expect(error.details.osErrorCode).toBe(2);
    });

    it.each([
        -2147483648,
        -1,
        0,
        2147483647,
    ])('should support valid i32 error codes: %s', osErrorCode => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                details: {
                    osErrorCode,
                },
            }),
        );

        expect(error.details.osErrorCode)
            .toBe(osErrorCode);
    });

    it.each([
        -2147483649,
        2147483648,
        1.5,
        '2',
        null,
    ])('should reject invalid i32 error codes: %s', osErrorCode => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                details: {
                    osErrorCode,
                },
            }),
        );

        expect(error).toBeInstanceOf(CsvProtocolError);
    });

    it('should ignore unknown diagnostic fields', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                details: {
                    reason: 'Failure',
                    futureProperty: 'Ignored',
                },
            }),
        );

        expect(error.details).toEqual({
            reason: 'Failure',
        });
    });

    it.each([
        { reason: 123 },
        { field: null },
        { resource: [] },
        { limit: '-1' },
        { actual: '1.5' },
        { byteOffset: 1024 },
    ])('should reject malformed known details: %s', details => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                details,
            }),
        );

        expect(error).toBeInstanceOf(CsvProtocolError);
    });
});

// ============================================================
// Protocol compatibility
// ============================================================

describe('NativeCsvErrorDecoder protocol validation', () => {

    it('should reject malformed JSON', () => {

        const original = new Error(
            CSV_ERROR_PREFIX + '{invalid-json',
        );

        const error =
            NativeCsvErrorDecoder.decode(original);

        expect(error).toBeInstanceOf(CsvProtocolError);

        expect(error.cause).toBe(original);
    });

    it.each([
        '',
        'null',
        '[]',
        '123',
        '"invalid"',
        '{}',
    ])('should reject invalid payloads: %s', payload => {

        const error = NativeCsvErrorDecoder.decode(
            new Error(CSV_ERROR_PREFIX + payload),
        );

        expect(error).toBeInstanceOf(CsvProtocolError);
    });

    it('should reject unsupported protocol versions', () => {

        const original = nativeError({
            version: 2,
        });

        const error =
            NativeCsvErrorDecoder.decode(original);

        expect(error).toBeInstanceOf(CsvProtocolError);

        expect(error.details.protocolVersion).toBe(2);

        expect(error.cause).toBe(original);
    });

    it.each([
        0,
        -1,
        1.5,
        '1',
        null,
        4294967296,
    ])('should reject invalid protocol versions: %s', version => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                version,
            }),
        );

        expect(error).toBeInstanceOf(CsvProtocolError);
    });

    it.each([
        { code: undefined },
        { code: 123 },
        { message: undefined },
        { message: null },
        { details: undefined },
        { details: null },
        { details: [] },
        { position: null },
        { position: {} },
    ])('should reject malformed envelopes: %s', overrides => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError(overrides),
        );

        expect(error).toBeInstanceOf(CsvProtocolError);
    });

    it('should ignore additional envelope fields', () => {

        const error = NativeCsvErrorDecoder.decode(
            nativeError({
                futureProperty: 'Ignored',
            }),
        );

        expect(error).toBeInstanceOf(CsvInternalError);
    });

    it('should preserve unknown native error codes', () => {

        const original = nativeError({
            code: 'CSV_FUTURE_ERROR',
            details: {
                reason: 'Future error',
            },
        });

        const error =
            NativeCsvErrorDecoder.decode(original);

        expect(error)
            .toBeInstanceOf(CsvUnknownNativeError);

        expect(error.code)
            .toBe(CsvErrorCode.UnknownNativeError);

        expect(error.details.nativeCode)
            .toBe('CSV_FUTURE_ERROR');

        expect(error.details.reason)
            .toBe('Future error');

        expect(error.cause).toBe(original);
    });
});

// ============================================================
// Non-protocol JavaScript errors
// ============================================================

describe('NativeCsvErrorDecoder unknown errors', () => {

    it('should preserve ordinary JavaScript errors', () => {

        const original = new Error('Unexpected failure');

        const error =
            NativeCsvErrorDecoder.decode(original);

        expect(error)
            .toBeInstanceOf(CsvUnknownNativeError);

        expect(error.message)
            .toBe('Unexpected failure');

        expect(error.cause).toBe(original);
    });

    it('should support thrown string values', () => {

        const error =
            NativeCsvErrorDecoder.decode('Failure');

        expect(error)
            .toBeInstanceOf(CsvUnknownNativeError);

        expect(error.message).toBe('Failure');

        expect(error.cause).toBe('Failure');
    });

    it('should decode protocol messages thrown as strings', () => {

        const original = nativeError({
            code: CsvErrorCode.Cancelled,
        }).message;

        const error =
            NativeCsvErrorDecoder.decode(original);

        expect(error).toBeInstanceOf(CsvCancelledError);

        expect(error.cause).toBe(original);
    });

    it.each([
        null,
        undefined,
        123,
        true,
        {},
        Symbol('error'),
    ])('should handle arbitrary thrown values: %s', value => {

        const error =
            NativeCsvErrorDecoder.decode(value);

        expect(error)
            .toBeInstanceOf(CsvUnknownNativeError);

        expect(error.cause).toBe(value);
    });

    it('should handle throwing message getters', () => {

        const original = {
            get message(): string {
                throw new Error('Getter failure');
            },
        };

        const error =
            NativeCsvErrorDecoder.decode(original);

        expect(error)
            .toBeInstanceOf(CsvUnknownNativeError);

        expect(error.cause).toBe(original);
    });

    it('should not decode embedded protocol prefixes', () => {

        const original = new Error(
            'Unexpected prefix: ' +
            nativeError().message,
        );

        const error =
            NativeCsvErrorDecoder.decode(original);

        expect(error)
            .toBeInstanceOf(CsvUnknownNativeError);
    });
});

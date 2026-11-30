
import {
    describe,
    expect,
    it,
} from 'vitest';

import {
    CsvError,
    CsvErrorCode,
    CsvOptionValidationError,
    CsvOptionsValidator,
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
    type CsvPosition,
} from '../typescript/index.js';

import {
    CsvOptionValidationError as LegacyValidationError,
} from '../typescript/validation/csv-option-validation-error.js';

describe('CsvError', () => {

    it('should extend JavaScript Error', () => {

        const error = new CsvError(
            CsvErrorCode.InternalError,
            'Internal failure',
        );

        expect(error).toBeInstanceOf(Error);

        expect(error).toBeInstanceOf(CsvError);

        expect(error.name).toBe('CsvError');

        expect(error.code)
            .toBe('CSV_INTERNAL_ERROR');

        expect(error.message)
            .toBe('Internal failure');
    });

    it('should preserve the original cause', () => {

        const cause = new Error('Native failure');

        const error = new CsvInternalError(
            'Internal CSV failure',
            { cause },
        );

        expect(error.cause).toBe(cause);
    });

    it('should expose an empty details object by default', () => {

        const error = new CsvInternalError('Failure');

        expect(error.details).toEqual({});

        expect(error.position).toBeUndefined();
    });

    it('should freeze error details', () => {

        const error = new CsvInternalError(
            'Failure',
            {
                details: {
                    reason: 'Unexpected failure',
                },
            },
        );

        expect(Object.isFrozen(error.details))
            .toBe(true);
    });

    it('should copy and freeze record positions', () => {

        const position: CsvPosition = {
            recordNumber: 1n,
            lineStart: 2n,
            lineEnd: 2n,
            byteOffset: 8n,
        };

        const error = new CsvRecordRejectedError(
            'Rejected record',
            { position },
        );

        expect(error.position).toEqual(position);

        expect(error.position).not.toBe(position);

        expect(Object.isFrozen(error.position))
            .toBe(true);
    });

    it('should not retain mutable details references', () => {

        const details = {
            reason: 'Original reason',
        };

        const error = new CsvInternalError(
            'Failure',
            { details },
        );

        details.reason = 'Modified reason';

        expect(error.details.reason)
            .toBe('Original reason');
    });
});

describe('CSV specialized errors', () => {

    const cases = [
        [
            new CsvIoError('Failure'),
            CsvErrorCode.IoError,
            'CsvIoError',
        ],
        [
            new CsvParserError('Failure'),
            CsvErrorCode.ParserError,
            'CsvParserError',
        ],
        [
            new CsvEncodingError(
                CsvErrorCode.InvalidEncoding,
                'Failure',
            ),
            CsvErrorCode.InvalidEncoding,
            'CsvEncodingError',
        ],
        [
            new CsvInvalidHeadersError('Failure'),
            CsvErrorCode.InvalidHeaders,
            'CsvInvalidHeadersError',
        ],
        [
            new CsvResourceLimitError('Failure'),
            CsvErrorCode.ResourceLimitExceeded,
            'CsvResourceLimitError',
        ],
        [
            new CsvRecordRejectedError('Failure'),
            CsvErrorCode.RecordRejected,
            'CsvRecordRejectedError',
        ],
        [
            new CsvSessionClosedError(),
            CsvErrorCode.SessionClosed,
            'CsvSessionClosedError',
        ],
        [
            new CsvSessionBusyError(),
            CsvErrorCode.SessionBusy,
            'CsvSessionBusyError',
        ],
        [
            new CsvCancelledError(),
            CsvErrorCode.Cancelled,
            'CsvCancelledError',
        ],
        [
            new CsvInternalError('Failure'),
            CsvErrorCode.InternalError,
            'CsvInternalError',
        ],
        [
            new CsvUnknownNativeError('Failure'),
            CsvErrorCode.UnknownNativeError,
            'CsvUnknownNativeError',
        ],
        [
            new CsvProtocolError('Failure'),
            CsvErrorCode.ProtocolError,
            'CsvProtocolError',
        ],
    ] as const;

    it.each(cases)(
        'should expose the correct error identity: %s',
        (error, code, name) => {

            expect(error).toBeInstanceOf(Error);

            expect(error).toBeInstanceOf(CsvError);

            expect(error.code).toBe(code);

            expect(error.name).toBe(name);
        },
    );
});

describe('CsvOptionValidationError', () => {

    it('should inherit from CsvError', () => {

        const error = new CsvOptionValidationError(
            'chunkSize',
            'Invalid chunk size',
        );

        expect(error).toBeInstanceOf(CsvError);

        expect(error.code)
            .toBe(CsvErrorCode.InvalidOption);

        expect(error.field).toBe('chunkSize');

        expect(error.reason)
            .toBe('Invalid chunk size');
    });

    it('should expose structured validation details', () => {

        const error = new CsvOptionValidationError(
            'chunkSize',
            'Expected a positive integer',
        );

        expect(error.details).toEqual({
            field: 'chunkSize',
            reason: 'Expected a positive integer',
        });
    });

    it('should preserve the original validation class identity', () => {

        expect(LegacyValidationError)
            .toBe(CsvOptionValidationError);
    });

    it('should preserve compatibility with the options validator', () => {

        expect(() => {
            CsvOptionsValidator.resolve({
                chunkSize: 0,
            });
        }).toThrow(CsvOptionValidationError);

        expect(() => {
            CsvOptionsValidator.resolve({
                chunkSize: 0,
            });
        }).toThrow(CsvError);
    });

    it('should support a native error message', () => {

        const error = new CsvOptionValidationError(
            'chunk_size',
            'Invalid value',
            {},
            'Original native message',
        );

        expect(error.message)
            .toBe('Original native message');
    });
});

describe('CsvEncodingError', () => {

    it.each([
        CsvErrorCode.UnsupportedEncoding,
        CsvErrorCode.InvalidEncoding,
        CsvErrorCode.EncodingMismatch,
    ])('should preserve encoding error code: %s', code => {

        const error = new CsvEncodingError(
            code,
            'Encoding failure',
        );

        expect(error.code).toBe(code);

        expect(error).toBeInstanceOf(CsvError);
    });
});


import {
    CsvError,
    type CsvErrorOptions,
} from './csv-error.js';

import {
    CsvErrorCode,
} from './csv-error-code.js';

// ============================================================
// Input / Output
// ============================================================

export class CsvIoError extends CsvError {

    public constructor(
        message: string,
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.IoError,
            message,
            options,
        );
    }
}

// ============================================================
// Parser
// ============================================================

export class CsvParserError extends CsvError {

    public constructor(
        message: string,
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.ParserError,
            message,
            options,
        );
    }
}

// ============================================================
// Encoding
// ============================================================

export type CsvEncodingErrorCode =
    | typeof CsvErrorCode.UnsupportedEncoding
    | typeof CsvErrorCode.InvalidEncoding
    | typeof CsvErrorCode.EncodingMismatch;

export class CsvEncodingError extends CsvError {

    public constructor(
        code: CsvEncodingErrorCode,
        message: string,
        options: CsvErrorOptions = {},
    ) {
        super(code, message, options);
    }
}

// ============================================================
// Headers
// ============================================================

export class CsvInvalidHeadersError extends CsvError {

    public constructor(
        message: string,
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.InvalidHeaders,
            message,
            options,
        );
    }
}

// ============================================================
// Resource limits
// ============================================================

export class CsvResourceLimitError extends CsvError {

    public constructor(
        message: string,
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.ResourceLimitExceeded,
            message,
            options,
        );
    }
}

// ============================================================
// Rejected records
// ============================================================

export class CsvRecordRejectedError extends CsvError {

    public constructor(
        message: string,
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.RecordRejected,
            message,
            options,
        );
    }
}

// ============================================================
// Session lifecycle
// ============================================================

export class CsvSessionClosedError extends CsvError {

    public constructor(
        message = 'CSV session is closed',
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.SessionClosed,
            message,
            options,
        );
    }
}

export class CsvSessionBusyError extends CsvError {

    public constructor(
        message = 'CSV session is busy',
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.SessionBusy,
            message,
            options,
        );
    }
}

export class CsvCancelledError extends CsvError {

    public constructor(
        message = 'CSV operation was cancelled',
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.Cancelled,
            message,
            options,
        );
    }
}

// ============================================================
// Internal errors
// ============================================================

export class CsvInternalError extends CsvError {

    public constructor(
        message: string,
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.InternalError,
            message,
            options,
        );
    }
}

// ============================================================
// Unknown native errors
// ============================================================

export class CsvUnknownNativeError extends CsvError {

    public constructor(
        message: string,
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.UnknownNativeError,
            message,
            options,
        );
    }
}

// ============================================================
// Protocol errors
// ============================================================

export class CsvProtocolError extends CsvError {

    public constructor(
        message: string,
        options: CsvErrorOptions = {},
    ) {
        super(
            CsvErrorCode.ProtocolError,
            message,
            options,
        );
    }
}

/**
 * Stable public CSV error identifiers.
 *
 * Native identifiers must remain synchronized
 * with the Rust NativeCsvErrorCode contract.
 */
export const CsvErrorCode = {

    InvalidOption: 'CSV_INVALID_OPTION',

    IoError: 'CSV_IO_ERROR',

    ParserError: 'CSV_PARSER_ERROR',

    UnsupportedEncoding: 'CSV_UNSUPPORTED_ENCODING',

    InvalidEncoding: 'CSV_INVALID_ENCODING',

    EncodingMismatch: 'CSV_ENCODING_MISMATCH',

    InvalidHeaders: 'CSV_INVALID_HEADERS',

    ResourceLimitExceeded: 'CSV_RESOURCE_LIMIT_EXCEEDED',

    RecordRejected: 'CSV_RECORD_REJECTED',

    SessionClosed: 'CSV_SESSION_CLOSED',

    SessionBusy: 'CSV_SESSION_BUSY',

    Cancelled: 'CSV_CANCELLED',

    InternalError: 'CSV_INTERNAL_ERROR',

    // TypeScript-specific errors.

    UnknownNativeError: 'CSV_UNKNOWN_NATIVE_ERROR',

    ProtocolError: 'CSV_PROTOCOL_ERROR',

} as const;

export type CsvErrorCode =
    typeof CsvErrorCode[keyof typeof CsvErrorCode];

/**
 * Native CSV error transport protocol.
 *
 * Must remain synchronized with
 * src/bindings/errors.rs.
 */

export const CSV_ERROR_PROTOCOL_VERSION = 1;

export const CSV_ERROR_PREFIX = 'TYORM_CSV_ERROR:';

export const CSV_U64_MAX = 18446744073709551615n;

/**
 * Native record position.
 *
 * Integer values are transported as decimal strings.
 */
export interface NativeCsvErrorPosition {

    readonly recordNumber: string;

    readonly lineStart: string;

    readonly lineEnd: string;

    readonly byteOffset: string;
}

/**
 * Native structured error details.
 */
export interface NativeCsvErrorDetails {

    readonly field?: string;

    readonly reason?: string;

    readonly encoding?: string;

    readonly requestedEncoding?: string;

    readonly detectedEncoding?: string;

    readonly byteOffset?: string;

    readonly resource?: string;

    readonly limit?: string;

    readonly actual?: string;

    readonly ioKind?: string;

    readonly osErrorCode?: number;
}

/**
 * Native CSV error protocol version 1.
 */
export interface NativeCsvErrorPayload {

    readonly version: number;

    readonly code: string;

    readonly message: string;

    readonly position?: NativeCsvErrorPosition;

    readonly details: NativeCsvErrorDetails;
}

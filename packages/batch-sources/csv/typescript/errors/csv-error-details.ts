/**
 * Structured diagnostic information associated
 * with a CSV error.
 */
export interface CsvErrorDetails {

    readonly field?: string;

    readonly reason?: string;

    readonly encoding?: string;

    readonly requestedEncoding?: string;

    readonly detectedEncoding?: string;

    readonly byteOffset?: bigint;

    readonly resource?: string;

    readonly limit?: bigint;

    readonly actual?: bigint;

    readonly ioKind?: string;

    readonly osErrorCode?: number;

    /**
     * Original error identifier when the native
     * error code is not recognized.
     */
    readonly nativeCode?: string;

    /**
     * Native protocol version, when available.
     */
    readonly protocolVersion?: number;
}

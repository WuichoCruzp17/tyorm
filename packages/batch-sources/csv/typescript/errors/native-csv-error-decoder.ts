
import type {
    CsvPosition,
} from '../contracts/index.js';

import {
    CsvError,
    type CsvErrorOptions,
} from './csv-error.js';

import {
    CsvErrorCode,
} from './csv-error-code.js';

import type {
    CsvErrorDetails,
} from './csv-error-details.js';

import {
    CsvOptionValidationError,
} from './csv-option-validation-error.js';

import {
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
} from './csv-errors.js';

import {
    CSV_ERROR_PREFIX,
    CSV_ERROR_PROTOCOL_VERSION,
    CSV_U64_MAX,
} from './native-csv-error-protocol.js';

type UnknownObject = Record<string, unknown>;

/**
 * Reconstructs public TypeScript errors from
 * native Rust CSV error messages.
 */
export class NativeCsvErrorDecoder {

    /**
     * Converts a native error into a public CSV error.
     *
     * Already decoded CSV errors are returned unchanged.
     */
    public static decode(error: unknown): CsvError {

        if (error instanceof CsvError) {
            return error;
        }

        const message = this.extractMessage(error);

        if (!message.startsWith(CSV_ERROR_PREFIX)) {
            return new CsvUnknownNativeError(
                message,
                {
                    cause: error,
                },
            );
        }

        const serialized = message.slice(
            CSV_ERROR_PREFIX.length,
        );

        try {
            const payload: unknown =
                JSON.parse(serialized);

            return this.decodePayload(
                payload,
                error,
            );
        } catch (decodingError) {

            const reason =
                this.extractMessage(decodingError);

            return new CsvProtocolError(
                `Invalid native CSV error protocol: ${reason}`,
                {
                    cause: error,
                    details: {
                        reason,
                    },
                },
            );
        }
    }

    /**
     * Decodes a validated protocol envelope.
     */
    private static decodePayload(
        value: unknown,
        cause: unknown,
    ): CsvError {

        const payload = this.requireObject(
            value,
            'payload',
        );

        const version = this.requireVersion(
            payload.version,
        );

        if (version !== CSV_ERROR_PROTOCOL_VERSION) {
            return new CsvProtocolError(
                `Unsupported native CSV error protocol version: ${version}`,
                {
                    cause,
                    details: {
                        protocolVersion: version,
                    },
                },
            );
        }

        const code = this.requireString(
            payload.code,
            'code',
        );

        const message = this.requireString(
            payload.message,
            'message',
        );

        const details = this.decodeDetails(
            payload.details,
        );

        const position = payload.position === undefined
            ? undefined
            : this.decodePosition(payload.position);

        const options: CsvErrorOptions = {
            cause,
            details,
            ...(position !== undefined
                ? { position }
                : {}),
        };

        return this.createTypedError(
            code,
            message,
            options,
        );
    }

    /**
     * Maps a native error identifier to its
     * corresponding public TypeScript class.
     */
    private static createTypedError(
        code: string,
        message: string,
        options: CsvErrorOptions,
    ): CsvError {

        switch (code) {

            case CsvErrorCode.InvalidOption:

                return new CsvOptionValidationError(
                    options.details?.field ?? 'unknown',
                    options.details?.reason ?? message,
                    options,
                    message,
                );

            case CsvErrorCode.IoError:

                return new CsvIoError(
                    message,
                    options,
                );

            case CsvErrorCode.ParserError:

                return new CsvParserError(
                    message,
                    options,
                );

            case CsvErrorCode.UnsupportedEncoding:
            case CsvErrorCode.InvalidEncoding:
            case CsvErrorCode.EncodingMismatch:

                return new CsvEncodingError(
                    code,
                    message,
                    options,
                );

            case CsvErrorCode.InvalidHeaders:

                return new CsvInvalidHeadersError(
                    message,
                    options,
                );

            case CsvErrorCode.ResourceLimitExceeded:

                return new CsvResourceLimitError(
                    message,
                    options,
                );

            case CsvErrorCode.RecordRejected:

                return new CsvRecordRejectedError(
                    message,
                    options,
                );

            case CsvErrorCode.SessionClosed:

                return new CsvSessionClosedError(
                    message,
                    options,
                );

            case CsvErrorCode.SessionBusy:

                return new CsvSessionBusyError(
                    message,
                    options,
                );

            case CsvErrorCode.Cancelled:

                return new CsvCancelledError(
                    message,
                    options,
                );

            case CsvErrorCode.InternalError:

                return new CsvInternalError(
                    message,
                    options,
                );

            default:

                return new CsvUnknownNativeError(
                    message,
                    {
                        ...options,
                        details: {
                            ...options.details,
                            nativeCode: code,
                        },
                    },
                );
        }
    }

    /**
     * Converts native decimal strings into
     * precise public bigint positions.
     */
    private static decodePosition(
        value: unknown,
    ): CsvPosition {

        const position = this.requireObject(
            value,
            'position',
        );

        const recordNumber = this.requireU64(
            position.recordNumber,
            'position.recordNumber',
        );

        const lineStart = this.requireU64(
            position.lineStart,
            'position.lineStart',
        );

        const lineEnd = this.requireU64(
            position.lineEnd,
            'position.lineEnd',
        );

        const byteOffset = this.requireU64(
            position.byteOffset,
            'position.byteOffset',
        );

        if (recordNumber === 0n) {
            throw new Error(
                'position.recordNumber must be one-based',
            );
        }

        if (lineStart === 0n) {
            throw new Error(
                'position.lineStart must be one-based',
            );
        }

        if (lineEnd < lineStart) {
            throw new Error(
                'position.lineEnd must not precede lineStart',
            );
        }

        return {
            recordNumber,
            lineStart,
            lineEnd,
            byteOffset,
        };
    }

    /**
     * Validates known diagnostic fields.
     *
     * Unknown fields are ignored to support
     * additive protocol evolution.
     */
    private static decodeDetails(
        value: unknown,
    ): CsvErrorDetails {

        const details = this.requireObject(
            value,
            'details',
        );

        const field = this.optionalString(
            details.field,
            'details.field',
        );

        const reason = this.optionalString(
            details.reason,
            'details.reason',
        );

        const encoding = this.optionalString(
            details.encoding,
            'details.encoding',
        );

        const requestedEncoding = this.optionalString(
            details.requestedEncoding,
            'details.requestedEncoding',
        );

        const detectedEncoding = this.optionalString(
            details.detectedEncoding,
            'details.detectedEncoding',
        );

        const byteOffset = this.optionalU64(
            details.byteOffset,
            'details.byteOffset',
        );

        const resource = this.optionalString(
            details.resource,
            'details.resource',
        );

        const limit = this.optionalU64(
            details.limit,
            'details.limit',
        );

        const actual = this.optionalU64(
            details.actual,
            'details.actual',
        );

        const ioKind = this.optionalString(
            details.ioKind,
            'details.ioKind',
        );

        const osErrorCode = this.optionalI32(
            details.osErrorCode,
            'details.osErrorCode',
        );

        return {
            ...(field !== undefined
                ? { field }
                : {}),

            ...(reason !== undefined
                ? { reason }
                : {}),

            ...(encoding !== undefined
                ? { encoding }
                : {}),

            ...(requestedEncoding !== undefined
                ? { requestedEncoding }
                : {}),

            ...(detectedEncoding !== undefined
                ? { detectedEncoding }
                : {}),

            ...(byteOffset !== undefined
                ? { byteOffset }
                : {}),

            ...(resource !== undefined
                ? { resource }
                : {}),

            ...(limit !== undefined
                ? { limit }
                : {}),

            ...(actual !== undefined
                ? { actual }
                : {}),

            ...(ioKind !== undefined
                ? { ioKind }
                : {}),

            ...(osErrorCode !== undefined
                ? { osErrorCode }
                : {}),
        };
    }

    // ========================================================
    // Protocol validation helpers
    // ========================================================

    private static requireObject(
        value: unknown,
        field: string,
    ): UnknownObject {

        if (
            typeof value !== 'object'
            || value === null
            || Array.isArray(value)
        ) {
            throw new Error(
                `${field} must be an object`,
            );
        }

        return value as UnknownObject;
    }

    private static requireString(
        value: unknown,
        field: string,
    ): string {

        if (typeof value !== 'string') {
            throw new Error(
                `${field} must be a string`,
            );
        }

        return value;
    }

    private static optionalString(
        value: unknown,
        field: string,
    ): string | undefined {

        return value === undefined
            ? undefined
            : this.requireString(value, field);
    }

    private static requireVersion(
        value: unknown,
    ): number {

        if (
            typeof value !== 'number'
            || !Number.isInteger(value)
            || value < 1
            || value > 0xffff_ffff
        ) {
            throw new Error(
                'version must be a positive u32 integer',
            );
        }

        return value;
    }

    private static requireU64(
        value: unknown,
        field: string,
    ): bigint {

        const text = this.requireString(
            value,
            field,
        );

        if (
            text.length === 0
            || text.length > 20
            || !/^(0|[1-9][0-9]*)$/.test(text)
        ) {
            throw new Error(
                `${field} must be an unsigned decimal string`,
            );
        }

        const result = BigInt(text);

        if (result > CSV_U64_MAX) {
            throw new Error(
                `${field} exceeds the u64 range`,
            );
        }

        return result;
    }

    private static optionalU64(
        value: unknown,
        field: string,
    ): bigint | undefined {

        return value === undefined
            ? undefined
            : this.requireU64(value, field);
    }

    private static optionalI32(
        value: unknown,
        field: string,
    ): number | undefined {

        if (value === undefined) {
            return undefined;
        }

        if (
            typeof value !== 'number'
            || !Number.isInteger(value)
            || value < -2147483648
            || value > 2147483647
        ) {
            throw new Error(
                `${field} must be an i32 integer`,
            );
        }

        return value;
    }

    /**
     * Safely extracts a diagnostic message from
     * an arbitrary thrown JavaScript value.
     */
    private static extractMessage(
        error: unknown,
    ): string {

        if (typeof error === 'string') {
            return error;
        }

        try {
            if (
                typeof error === 'object'
                && error !== null
                && 'message' in error
                && typeof error.message === 'string'
            ) {
                return error.message;
            }
        } catch {
            // A hostile getter or proxy must not
            // prevent error reconstruction.
        }

        return 'Unknown native CSV error';
    }
}

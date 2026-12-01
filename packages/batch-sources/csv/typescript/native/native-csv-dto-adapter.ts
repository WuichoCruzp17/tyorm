
import {
    CsvSessionState,
    CsvAnomalyCode,
    CsvAnomalySeverity,
    type CsvAnomaly,
    type CsvPosition,
    type CsvRecord,
    type CsvChunk,
    type CsvHeaders,
    type CsvSessionStatistics,
} from '../contracts/index.js';

import {
    CsvProtocolError,
} from '../errors/index.js';

import type {
    NativeCsvPosition,
    NativeCsvAnomaly,
    NativeCsvRecord,
    NativeCsvChunk,
    NativeCsvHeaders,
    NativeCsvSessionStatistics,
} from './native-csv-session.js';

const U64_MAX = 18446744073709551615n;

/**
 * Converts native NAPI-RS DTOs into public
 * TypeScript CSV contracts.
 *
 * Record values are reused without additional
 * array or string copies.
 */
export class NativeCsvDtoAdapter {

    // ========================================================
    // Position
    // ========================================================

    public static toPosition(
        native: NativeCsvPosition,
    ): CsvPosition {

        return {
            recordNumber: this.toBigInt(
                native.recordNumber,
                'recordNumber',
            ),

            lineStart: this.toBigInt(
                native.lineStart,
                'lineStart',
            ),

            lineEnd: this.toBigInt(
                native.lineEnd,
                'lineEnd',
            ),

            byteOffset: this.toBigInt(
                native.byteOffset,
                'byteOffset',
            ),
        };
    }

    // ========================================================
    // Anomaly
    // ========================================================

    public static toAnomaly(
        native: NativeCsvAnomaly,
    ): CsvAnomaly {

        return {
            code: this.requireEnumValue(
                native.code,
                Object.values(CsvAnomalyCode),
                'anomaly.code',
            ),

            severity: this.requireEnumValue(
                native.severity,
                Object.values(CsvAnomalySeverity),
                'anomaly.severity',
            ),

            message: native.message,

            ...(native.columnIndex != null
                ? {
                    columnIndex: this.toNumber(
                        native.columnIndex,
                        'columnIndex',
                    ),
                }
                : {}),
        };
    }

    // ========================================================
    // Record
    // ========================================================

    public static toRecord(
        native: NativeCsvRecord,
    ): CsvRecord {

        return {
            position: this.toPosition(
                native.position,
            ),

            values: native.values,

            anomalies: native.anomalies.map(
                anomaly => this.toAnomaly(anomaly),
            ),

            valid: native.valid,

            hasAnomalies: native.hasAnomalies,
        };
    }

    // ========================================================
    // Chunk
    // ========================================================

    public static toChunk(
        native: NativeCsvChunk,
    ): CsvChunk {

        return {
            chunkNumber: this.toBigInt(
                native.chunkNumber,
                'chunkNumber',
            ),

            records: native.records.map(
                record => this.toRecord(record),
            ),

            payloadBytes: this.toBigInt(
                native.payloadBytes,
                'payloadBytes',
            ),

            recordCount: this.toNumber(
                native.recordCount,
                'recordCount',
            ),

            validCount: this.toNumber(
                native.validCount,
                'validCount',
            ),

            invalidCount: this.toNumber(
                native.invalidCount,
                'invalidCount',
            ),
        };
    }

    // ========================================================
    // Headers
    // ========================================================

    public static toHeaders(
        native: NativeCsvHeaders,
    ): CsvHeaders {

        return {
            names: native.names,

            originalNames: native.originalNames,

            count: this.toNumber(
                native.count,
                'headers.count',
            ),

            wasNormalized: native.wasNormalized,

            normalizedCount: this.toNumber(
                native.normalizedCount,
                'headers.normalizedCount',
            ),
        };
    }

    // ========================================================
    // Statistics
    // ========================================================

    public static toStatistics(
        native: NativeCsvSessionStatistics,
    ): CsvSessionStatistics {

        return {
            recordsRead: this.toBigInt(
                native.recordsRead,
                'recordsRead',
            ),

            recordsDelivered: this.toBigInt(
                native.recordsDelivered,
                'recordsDelivered',
            ),

            validRecords: this.toBigInt(
                native.validRecords,
                'validRecords',
            ),

            invalidRecords: this.toBigInt(
                native.invalidRecords,
                'invalidRecords',
            ),

            recordsWithWarnings: this.toBigInt(
                native.recordsWithWarnings,
                'recordsWithWarnings',
            ),

            warningCount: this.toBigInt(
                native.warningCount,
                'warningCount',
            ),

            errorCount: this.toBigInt(
                native.errorCount,
                'errorCount',
            ),

            fatalCount: this.toBigInt(
                native.fatalCount,
                'fatalCount',
            ),

            chunksDelivered: this.toBigInt(
                native.chunksDelivered,
                'chunksDelivered',
            ),

            payloadBytesDelivered: this.toBigInt(
                native.payloadBytesDelivered,
                'payloadBytesDelivered',
            ),

            undeliveredRecords: this.toBigInt(
                native.undeliveredRecords,
                'undeliveredRecords',
            ),
        };
    }

    // ========================================================
    // Session state
    // ========================================================

    public static toState(
        native: string,
    ): CsvSessionState {

        switch (native) {

            case CsvSessionState.Active:
                return CsvSessionState.Active;

            case CsvSessionState.Completed:
                return CsvSessionState.Completed;

            case CsvSessionState.Cancelled:
                return CsvSessionState.Cancelled;

            case CsvSessionState.Failed:
                return CsvSessionState.Failed;

            case CsvSessionState.Closed:
                return CsvSessionState.Closed;

            default:

                throw new CsvProtocolError(
                    `Unknown native CSV session state: ${native}`,
                    {
                        details: {
                            reason: 'Invalid native session state',
                        },
                    },
                );
        }
    }

    // ========================================================
    // Numeric conversion
    // ========================================================

    private static toBigInt(
        value: string,
        field: string,
    ): bigint {

        if (
            typeof value !== 'string'
            || value.length === 0
            || value.length > 20
            || !/^(0|[1-9][0-9]*)$/.test(value)
        ) {
            throw this.invalidNumericValue(field);
        }

        const result = BigInt(value);

        if (result > U64_MAX) {
            throw this.invalidNumericValue(field);
        }

        return result;
    }

    private static toNumber(
        value: string,
        field: string,
    ): number {

        const parsed = this.toBigInt(
            value,
            field,
        );

        if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
            throw this.invalidNumericValue(field);
        }

        return Number(parsed);
    }

    private static requireEnumValue<T extends string>(
        value: string,
        allowedValues: readonly T[],
        field: string,
    ): T {
        const validValue = allowedValues.find(
            allowedValue => allowedValue === value,
        );

        if (validValue === undefined) {
            throw new CsvProtocolError(
                `Unknown native CSV value for "${field}": ${value}`,
                {
                    details: {
                        field,
                        reason: 'Unknown enum value',
                    },
                },
            );
        }

        return validValue;
    }

    private static invalidNumericValue(
        field: string,
    ): CsvProtocolError {

        return new CsvProtocolError(
            `Invalid native numeric value for "${field}"`,
            {
                details: {
                    field,
                    reason: 'Invalid or out-of-range integer',
                },
            },
        );
    }
}

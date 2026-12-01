
import {
    describe,
    expect,
    expectTypeOf,
    it,
} from 'vitest';

import {
    CsvEncoding,
    CsvTrim,
    CsvErrorPolicy,
    CsvAnomalyCode,
    CsvAnomalySeverity,
    CsvSessionState,
    type CsvReaderOptions,
    type CsvSourceOptions,
    type CsvPosition,
    type CsvAnomaly,
    type CsvRecord,
    type CsvChunk,
    type CsvHeaders,
    type CsvSessionStatistics,
} from '../typescript/index.js';

// ============================================================
// Encoding
// ============================================================

describe('CsvEncoding', () => {

    it('should expose all supported encodings', () => {
        expect(Object.values(CsvEncoding)).toEqual([
            'Utf8',
            'Windows1252',
            'Utf16Le',
            'Utf16Be',
            'Auto',
        ]);
    });

    it('should expose strongly typed values', () => {
        expectTypeOf(CsvEncoding.Utf8)
            .toEqualTypeOf<'Utf8'>();
    });
});

// ============================================================
// Normalization
// ============================================================

describe('CsvTrim', () => {

    it('should expose all normalization modes', () => {
        expect(Object.values(CsvTrim)).toEqual([
            'None',
            'Headers',
            'Fields',
            'All',
        ]);
    });
});

// ============================================================
// Error policy
// ============================================================

describe('CsvErrorPolicy', () => {

    it('should expose all error policies', () => {
        expect(Object.values(CsvErrorPolicy)).toEqual([
            'FailFast',
            'ContinueOnError',
        ]);
    });
});

// ============================================================
// Options
// ============================================================

describe('CsvReaderOptions', () => {

    it('should allow empty options', () => {
        const options: CsvReaderOptions = {};

        expect(options).toEqual({});
    });

    it('should support all reader options', () => {
        const options: CsvReaderOptions = {
            delimiter: ',',
            quote: '"',
            escape: '\\',
            doubleQuote: true,
            hasHeaders: true,
            encoding: CsvEncoding.Auto,
            trim: CsvTrim.All,
            errorPolicy:
                CsvErrorPolicy.ContinueOnError,
            chunkSize: 1000,
            maxColumns: 1024,
            maxFieldBytes: 1048576,
            maxRecordBytes: 8388608,
            maxChunkBytes: 16777216,
        };

        expect(options.chunkSize).toBe(1000);

        expect(options.encoding).toBe('Auto');
    });

    it('should support AbortSignal in source options', () => {
        const controller = new AbortController();

        const options: CsvSourceOptions = {
            chunkSize: 1000,
            signal: controller.signal,
        };

        expect(options.signal)
            .toBe(controller.signal);
    });
});

// ============================================================
// Positions
// ============================================================

describe('CsvPosition', () => {

    it('should preserve large integer positions', () => {
        const position: CsvPosition = {
            recordNumber: 9007199254740993n,
            lineStart: 9007199254740993n,
            lineEnd: 9007199254740994n,
            byteOffset: 18446744073709551615n,
        };

        expect(position.recordNumber + 1n)
            .toBe(9007199254740994n);

        expect(position.byteOffset)
            .toBe(18446744073709551615n);
    });

    it('should use bigint for all position fields', () => {
        expectTypeOf<CsvPosition['recordNumber']>()
            .toEqualTypeOf<bigint>();

        expectTypeOf<CsvPosition['lineStart']>()
            .toEqualTypeOf<bigint>();

        expectTypeOf<CsvPosition['lineEnd']>()
            .toEqualTypeOf<bigint>();

        expectTypeOf<CsvPosition['byteOffset']>()
            .toEqualTypeOf<bigint>();
    });
});

// ============================================================
// Anomalies
// ============================================================

describe('CsvAnomaly', () => {

    it('should expose all anomaly codes', () => {
        expect(Object.values(CsvAnomalyCode))
            .toEqual([
                'InvalidEncoding',
                'InvalidColumnCount',
                'MissingColumn',
                'UnexpectedColumn',
                'DuplicateHeader',
                'EmptyHeader',
                'MalformedRecord',
                'UnclosedQuote',
                'ControlCharacter',
                'NullByte',
                'SuspiciousCharacter',
                'FieldTooLarge',
                'RecordTooLarge',
                'TooManyColumns',
            ]);
    });

    it('should expose all severity levels', () => {
        expect(Object.values(CsvAnomalySeverity))
            .toEqual([
                'Warning',
                'Error',
                'Fatal',
            ]);
    });

    it('should support column-specific anomalies', () => {
        const anomaly: CsvAnomaly = {
            code: CsvAnomalyCode.MissingColumn,
            severity: CsvAnomalySeverity.Error,
            columnIndex: 2,
            message: 'Missing column',
        };

        expect(anomaly.columnIndex).toBe(2);
    });

    it('should support record-level anomalies', () => {
        const anomaly: CsvAnomaly = {
            code: CsvAnomalyCode.InvalidColumnCount,
            severity: CsvAnomalySeverity.Error,
            message: 'Invalid column count',
        };

        expect(anomaly.columnIndex)
            .toBeUndefined();
    });
});

// ============================================================
// Records
// ============================================================

describe('CsvRecord', () => {

    it('should represent valid records', () => {
        const record: CsvRecord = {
            position: {
                recordNumber: 1n,
                lineStart: 2n,
                lineEnd: 2n,
                byteOffset: 8n,
            },
            values: ['1', 'Alice'],
            anomalies: [],
            valid: true,
            hasAnomalies: false,
        };

        expect(record.valid).toBe(true);

        expect(record.values)
            .toEqual(['1', 'Alice']);
    });

    it('should represent invalid records', () => {
        const record: CsvRecord = {
            position: {
                recordNumber: 2n,
                lineStart: 3n,
                lineEnd: 3n,
                byteOffset: 16n,
            },
            values: ['2'],
            anomalies: [
                {
                    code: CsvAnomalyCode.MissingColumn,
                    severity: CsvAnomalySeverity.Error,
                    columnIndex: 1,
                    message: 'Missing column',
                },
            ],
            valid: false,
            hasAnomalies: true,
        };

        expect(record.valid).toBe(false);

        expect(record.anomalies).toHaveLength(1);
    });

    it('should expose readonly record collections', () => {
        expectTypeOf<CsvRecord['values']>()
            .toEqualTypeOf<readonly string[]>();

        expectTypeOf<CsvRecord['anomalies']>()
            .toEqualTypeOf<readonly CsvAnomaly[]>();
    });
});

// ============================================================
// Chunks
// ============================================================

describe('CsvChunk', () => {

    it('should represent a chunk of records', () => {
        const record: CsvRecord = {
            position: {
                recordNumber: 1n,
                lineStart: 2n,
                lineEnd: 2n,
                byteOffset: 8n,
            },
            values: ['1', 'Alice'],
            anomalies: [],
            valid: true,
            hasAnomalies: false,
        };

        const chunk: CsvChunk = {
            chunkNumber: 1n,
            records: [record],
            payloadBytes: 6n,
            recordCount: 1,
            validCount: 1,
            invalidCount: 0,
        };

        expect(chunk.recordCount).toBe(1);

        expect(chunk.payloadBytes).toBe(6n);

        expect(chunk.records[0]).toBe(record);
    });

    it('should expose readonly chunk records', () => {
        expectTypeOf<CsvChunk['records']>()
            .toEqualTypeOf<readonly CsvRecord[]>();
    });
});

// ============================================================
// Headers
// ============================================================

describe('CsvHeaders', () => {

    it('should preserve original header names', () => {
        const headers: CsvHeaders = {
            names: ['id', 'name'],
            originalNames: [' id ', ' name '],
            count: 2,
            wasNormalized: true,
            normalizedCount: 2,
        };

        expect(headers.names)
            .toEqual(['id', 'name']);

        expect(headers.originalNames)
            .toEqual([' id ', ' name ']);

        expect(headers.wasNormalized).toBe(true);
    });
});

// ============================================================
// Session state
// ============================================================

describe('CsvSessionState', () => {

    it('should expose public lifecycle states', () => {
        expect(Object.values(CsvSessionState))
            .toEqual([
                'Active',
                'Completed',
                'Cancelled',
                'Failed',
                'Closed',
            ]);
    });

    it('should not expose internal concurrency states', () => {
        expect(Object.values(CsvSessionState))
            .not.toContain('Busy');

        expect(Object.values(CsvSessionState))
            .not.toContain('Closing');

        expect(Object.values(CsvSessionState))
            .not.toContain('ClosedBusy');
    });
});

// ============================================================
// Statistics
// ============================================================

describe('CsvSessionStatistics', () => {

    it('should represent empty statistics', () => {
        const statistics: CsvSessionStatistics = {
            recordsRead: 0n,
            recordsDelivered: 0n,
            validRecords: 0n,
            invalidRecords: 0n,
            recordsWithWarnings: 0n,
            warningCount: 0n,
            errorCount: 0n,
            fatalCount: 0n,
            chunksDelivered: 0n,
            payloadBytesDelivered: 0n,
            undeliveredRecords: 0n,
        };

        expect(
            Object.values(statistics)
                .every(value => value === 0n),
        ).toBe(true);
    });

    it('should preserve cumulative counter precision', () => {
        const statistics: CsvSessionStatistics = {
            recordsRead: 9007199254740993n,
            recordsDelivered: 9007199254740992n,
            validRecords: 9007199254740991n,
            invalidRecords: 1n,
            recordsWithWarnings: 0n,
            warningCount: 0n,
            errorCount: 1n,
            fatalCount: 0n,
            chunksDelivered: 9007199254741n,
            payloadBytesDelivered: 18446744073709551615n,
            undeliveredRecords: 1n,
        };

        expect(
            statistics.recordsRead
                - statistics.recordsDelivered,
        ).toBe(1n);

        expect(
            statistics.validRecords
                + statistics.invalidRecords,
        ).toBe(statistics.recordsDelivered);
    });
});

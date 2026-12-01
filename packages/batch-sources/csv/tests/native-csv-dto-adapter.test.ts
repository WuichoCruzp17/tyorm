
import {
    describe,
    expect,
    it,
} from 'vitest';

import {
    CsvProtocolError,
    CsvSessionState,
} from '../typescript/index.js';

import {
    NativeCsvDtoAdapter,
} from '../typescript/native/native-csv-dto-adapter.js';

import type {
    NativeCsvPosition,
    NativeCsvRecord,
    NativeCsvChunk,
    NativeCsvSessionStatistics,
} from '../typescript/native/native-csv-session.js';

function createPosition(
    overrides: Partial<NativeCsvPosition> = {},
): NativeCsvPosition {

    return {
        recordNumber: '1',
        lineStart: '2',
        lineEnd: '2',
        byteOffset: '8',
        ...overrides,
    };
}

function createRecord(
    overrides: Partial<NativeCsvRecord> = {},
): NativeCsvRecord {

    return {
        position: createPosition(),
        values: ['1', 'Alice'],
        anomalies: [],
        valid: true,
        hasAnomalies: false,
        ...overrides,
    };
}

function createChunk(
    overrides: Partial<NativeCsvChunk> = {},
): NativeCsvChunk {

    return {
        chunkNumber: '1',
        records: [createRecord()],
        payloadBytes: '6',
        recordCount: '1',
        validCount: '1',
        invalidCount: '0',
        ...overrides,
    };
}

function createStatistics(
    overrides: Partial<NativeCsvSessionStatistics> = {},
): NativeCsvSessionStatistics {

    return {
        recordsRead: '10',
        recordsDelivered: '10',
        validRecords: '8',
        invalidRecords: '2',
        recordsWithWarnings: '1',
        warningCount: '1',
        errorCount: '2',
        fatalCount: '0',
        chunksDelivered: '2',
        payloadBytesDelivered: '100',
        undeliveredRecords: '0',
        ...overrides,
    };
}

// ============================================================
// Position
// ============================================================

describe('NativeCsvDtoAdapter positions', () => {

    it('should convert native positions to bigint', () => {

        const position = NativeCsvDtoAdapter.toPosition(
            createPosition(),
        );

        expect(position).toEqual({
            recordNumber: 1n,
            lineStart: 2n,
            lineEnd: 2n,
            byteOffset: 8n,
        });
    });

    it('should preserve full u64 precision', () => {

        const position = NativeCsvDtoAdapter.toPosition(
            createPosition({
                recordNumber: '9007199254740993',
                byteOffset: '18446744073709551615',
            }),
        );

        expect(position.recordNumber)
            .toBe(9007199254740993n);

        expect(position.byteOffset)
            .toBe(18446744073709551615n);
    });

    it.each([
        '',
        '-1',
        '1.5',
        '1e5',
        'NaN',
        'Infinity',
        '01',
        ' 1',
        '1 ',
        '18446744073709551616',
    ])('should reject invalid numeric values: %s', value => {

        expect(() => {
            NativeCsvDtoAdapter.toPosition(
                createPosition({
                    byteOffset: value,
                }),
            );
        }).toThrow(CsvProtocolError);
    });
});

// ============================================================
// Anomalies
// ============================================================

describe('NativeCsvDtoAdapter anomalies', () => {

    it('should convert anomaly column indexes', () => {

        const anomaly = NativeCsvDtoAdapter.toAnomaly({
            code: 'MissingColumn',
            severity: 'Error',
            columnIndex: '2',
            message: 'Missing column',
        });

        expect(anomaly).toEqual({
            code: 'MissingColumn',
            severity: 'Error',
            columnIndex: 2,
            message: 'Missing column',
        });
    });

    it('should reject unknown anomaly codes', () => {

        expect(() => {
            NativeCsvDtoAdapter.toAnomaly({
                code: 'UnknownCode',
                severity: 'Error',
                message: 'Unknown anomaly',
            });
        }).toThrow(CsvProtocolError);
    });

    it('should reject unknown anomaly severities', () => {

        expect(() => {
            NativeCsvDtoAdapter.toAnomaly({
                code: 'MissingColumn',
                severity: 'UnknownSeverity',
                message: 'Unknown anomaly',
            });
        }).toThrow(CsvProtocolError);
    });

    it('should support anomalies without column indexes', () => {

        const anomaly = NativeCsvDtoAdapter.toAnomaly({
            code: 'InvalidColumnCount',
            severity: 'Error',
            message: 'Invalid column count',
        });

        expect(anomaly.columnIndex).toBeUndefined();

        expect(anomaly)
            .not.toHaveProperty('columnIndex');
    });

    it('should preserve zero-based column indexes', () => {

        const anomaly = NativeCsvDtoAdapter.toAnomaly({
            code: 'NullByte',
            severity: 'Error',
            columnIndex: '0',
            message: 'Null byte',
        });

        expect(anomaly.columnIndex).toBe(0);
    });
});

// ============================================================
// Records
// ============================================================

describe('NativeCsvDtoAdapter records', () => {

    it('should convert native records', () => {

        const record = NativeCsvDtoAdapter.toRecord(
            createRecord(),
        );

        expect(record.values).toEqual(['1', 'Alice']);

        expect(record.valid).toBe(true);

        expect(record.hasAnomalies).toBe(false);

        expect(record.position.recordNumber).toBe(1n);
    });

    it('should reuse the native values array', () => {

        const native = createRecord();

        const record =
            NativeCsvDtoAdapter.toRecord(native);

        expect(record.values).toBe(native.values);
    });

    it('should preserve Unicode field values', () => {

        const values = [
            'México',
            '日本',
            '😀',
            'José',
        ];

        const record = NativeCsvDtoAdapter.toRecord(
            createRecord({ values }),
        );

        expect(record.values).toBe(values);
    });

    it('should preserve invalid records and anomalies', () => {

        const record = NativeCsvDtoAdapter.toRecord(
            createRecord({
                valid: false,
                hasAnomalies: true,
                anomalies: [
                    {
                        code: 'MissingColumn',
                        severity: 'Error',
                        columnIndex: '1',
                        message: 'Missing column',
                    },
                ],
            }),
        );

        expect(record.valid).toBe(false);

        expect(record.hasAnomalies).toBe(true);

        expect(record.anomalies).toHaveLength(1);

        expect(record.anomalies[0]?.columnIndex)
            .toBe(1);
    });
});

// ============================================================
// Chunks
// ============================================================

describe('NativeCsvDtoAdapter chunks', () => {

    it('should convert native chunks', () => {

        const chunk = NativeCsvDtoAdapter.toChunk(
            createChunk(),
        );

        expect(chunk.chunkNumber).toBe(1n);

        expect(chunk.payloadBytes).toBe(6n);

        expect(chunk.recordCount).toBe(1);

        expect(chunk.validCount).toBe(1);

        expect(chunk.invalidCount).toBe(0);

        expect(chunk.records).toHaveLength(1);
    });

    it('should preserve record order', () => {

        const chunk = NativeCsvDtoAdapter.toChunk(
            createChunk({
                records: [
                    createRecord({
                        values: ['1'],
                    }),
                    createRecord({
                        values: ['2'],
                    }),
                    createRecord({
                        values: ['3'],
                    }),
                ],
                recordCount: '3',
                validCount: '3',
            }),
        );

        expect(
            chunk.records.map(record => record.values[0]),
        ).toEqual(['1', '2', '3']);
    });

    it('should reuse field arrays inside chunks', () => {

        const native = createChunk();

        const chunk =
            NativeCsvDtoAdapter.toChunk(native);

        expect(chunk.records[0]?.values)
            .toBe(native.records[0]?.values);
    });

    it('should reject unsafe local numeric counters', () => {

        expect(() => {
            NativeCsvDtoAdapter.toChunk(
                createChunk({
                    recordCount: '9007199254740992',
                }),
            );
        }).toThrow(CsvProtocolError);
    });
});

// ============================================================
// Headers
// ============================================================

describe('NativeCsvDtoAdapter headers', () => {

    it('should convert native headers', () => {

        const headers = NativeCsvDtoAdapter.toHeaders({
            names: ['id', 'name'],
            originalNames: ['id', 'name'],
            count: '2',
            wasNormalized: false,
            normalizedCount: '0',
        });

        expect(headers.count).toBe(2);

        expect(headers.normalizedCount).toBe(0);

        expect(headers.names).toEqual(['id', 'name']);
    });

    it('should preserve normalized header metadata', () => {

        const headers = NativeCsvDtoAdapter.toHeaders({
            names: ['id', 'name'],
            originalNames: [' id ', ' name '],
            count: '2',
            wasNormalized: true,
            normalizedCount: '2',
        });

        expect(headers.wasNormalized).toBe(true);

        expect(headers.normalizedCount).toBe(2);

        expect(headers.originalNames)
            .toEqual([' id ', ' name ']);
    });

    it('should reuse header arrays', () => {

        const names = ['id', 'name'];

        const originalNames = [' id ', ' name '];

        const headers = NativeCsvDtoAdapter.toHeaders({
            names,
            originalNames,
            count: '2',
            wasNormalized: true,
            normalizedCount: '2',
        });

        expect(headers.names).toBe(names);

        expect(headers.originalNames)
            .toBe(originalNames);
    });
});

// ============================================================
// Statistics
// ============================================================

describe('NativeCsvDtoAdapter statistics', () => {

    it('should convert all statistics to bigint', () => {

        const statistics =
            NativeCsvDtoAdapter.toStatistics(
                createStatistics(),
            );

        expect(statistics).toEqual({
            recordsRead: 10n,
            recordsDelivered: 10n,
            validRecords: 8n,
            invalidRecords: 2n,
            recordsWithWarnings: 1n,
            warningCount: 1n,
            errorCount: 2n,
            fatalCount: 0n,
            chunksDelivered: 2n,
            payloadBytesDelivered: 100n,
            undeliveredRecords: 0n,
        });
    });

    it('should preserve large cumulative counters', () => {

        const statistics =
            NativeCsvDtoAdapter.toStatistics(
                createStatistics({
                    recordsRead: '9007199254740993',
                }),
            );

        expect(statistics.recordsRead)
            .toBe(9007199254740993n);
    });

    it('should preserve undelivered record counts', () => {

        const statistics =
            NativeCsvDtoAdapter.toStatistics(
                createStatistics({
                    recordsRead: '15',
                    recordsDelivered: '10',
                    undeliveredRecords: '5',
                }),
            );

        expect(statistics.undeliveredRecords).toBe(5n);
    });
});

// ============================================================
// Session states
// ============================================================

describe('NativeCsvDtoAdapter session states', () => {

    it.each(Object.values(CsvSessionState))(
        'should convert native session state: %s',
        state => {

            expect(
                NativeCsvDtoAdapter.toState(state),
            ).toBe(state);
        },
    );

    it.each([
        '',
        'Unknown',
        'active',
        'Running',
        'Pending',
    ])('should reject unknown states: %s', state => {

        expect(() => {
            NativeCsvDtoAdapter.toState(state);
        }).toThrow(CsvProtocolError);
    });
});

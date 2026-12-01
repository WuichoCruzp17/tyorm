
/**
 * Severity of a detected CSV anomaly.
 */
export const CsvAnomalySeverity = {
    Warning: 'Warning',
    Error: 'Error',
    Fatal: 'Fatal',
} as const;

export type CsvAnomalySeverity =
    typeof CsvAnomalySeverity[
        keyof typeof CsvAnomalySeverity
    ];

/**
 * Machine-readable CSV anomaly identifiers.
 */
export const CsvAnomalyCode = {
    InvalidEncoding: 'InvalidEncoding',
    InvalidColumnCount: 'InvalidColumnCount',
    MissingColumn: 'MissingColumn',
    UnexpectedColumn: 'UnexpectedColumn',
    DuplicateHeader: 'DuplicateHeader',
    EmptyHeader: 'EmptyHeader',
    MalformedRecord: 'MalformedRecord',
    UnclosedQuote: 'UnclosedQuote',
    ControlCharacter: 'ControlCharacter',
    NullByte: 'NullByte',
    SuspiciousCharacter: 'SuspiciousCharacter',
    FieldTooLarge: 'FieldTooLarge',
    RecordTooLarge: 'RecordTooLarge',
    TooManyColumns: 'TooManyColumns',
} as const;

export type CsvAnomalyCode =
    typeof CsvAnomalyCode[
        keyof typeof CsvAnomalyCode
    ];

/**
 * Structural or content anomaly associated
 * with a CSV record.
 */
export interface CsvAnomaly {

    readonly code: CsvAnomalyCode;

    readonly severity: CsvAnomalySeverity;

    /**
     * Zero-based column index, when applicable.
     */
    readonly columnIndex?: number;

    /**
     * Human-readable diagnostic message.
     */
    readonly message: string;
}


/**
 * CSV header metadata.
 */
export interface CsvHeaders {

    /**
     * Normalized column names.
     */
    readonly names: readonly string[];

    /**
     * Column names before normalization.
     */
    readonly originalNames: readonly string[];

    /**
     * Number of header columns.
     */
    readonly count: number;

    /**
     * Indicates whether header normalization
     * changed at least one column name.
     */
    readonly wasNormalized: boolean;

    /**
     * Number of normalized column names.
     */
    readonly normalizedCount: number;
}

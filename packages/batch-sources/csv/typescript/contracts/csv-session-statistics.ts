
/**
 * Immutable snapshot of CSV session statistics.
 *
 * All cumulative counters use bigint to preserve
 * the precision of native Rust u64 values.
 */
export interface CsvSessionStatistics {

    readonly recordsRead: bigint;

    readonly recordsDelivered: bigint;

    readonly validRecords: bigint;

    readonly invalidRecords: bigint;

    readonly recordsWithWarnings: bigint;

    readonly warningCount: bigint;

    readonly errorCount: bigint;

    readonly fatalCount: bigint;

    readonly chunksDelivered: bigint;

    readonly payloadBytesDelivered: bigint;

    /**
     * Records read by the engine but not included
     * in committed chunks.
     */
    readonly undeliveredRecords: bigint;
}

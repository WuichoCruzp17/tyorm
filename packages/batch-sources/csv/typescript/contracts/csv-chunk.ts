
import type { CsvRecord } from './csv-record.js';

/**
 * A batch of CSV records delivered by the source.
 */
export interface CsvChunk {

    /**
     * One-based chunk sequence number.
     */
    readonly chunkNumber: bigint;

    /**
     * Records contained in the chunk.
     */
    readonly records: readonly CsvRecord[];

    /**
     * Total normalized field payload size in bytes.
     */
    readonly payloadBytes: bigint;

    /**
     * Total number of records in this chunk.
     */
    readonly recordCount: number;

    /**
     * Number of valid records.
     */
    readonly validCount: number;

    /**
     * Number of invalid records.
     */
    readonly invalidCount: number;
}

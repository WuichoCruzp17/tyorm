
/**
 * Position of a data record in the CSV input.
 */
export interface CsvPosition {

    /**
     * One-based data record number.
     * The header record is excluded.
     */
    readonly recordNumber: bigint;

    /**
     * One-based starting line number.
     */
    readonly lineStart: bigint;

    /**
     * One-based ending line number.
     */
    readonly lineEnd: bigint;

    /**
     * Zero-based byte offset in the decoded UTF-8 stream.
     *
     * Does not necessarily represent the original
     * byte offset in a transcoded input file.
     */
    readonly byteOffset: bigint;
}

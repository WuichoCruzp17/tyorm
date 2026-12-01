
import type { CsvPosition } from './csv-position.js';
import type { CsvAnomaly } from './csv-anomaly.js';

/**
 * Raw CSV data record after structural validation
 * and configured normalization.
 */
export interface CsvRecord {

    readonly position: CsvPosition;

    /**
     * Column values in their original column order.
     *
     * Values remain strings. No automatic business
     * type conversion is performed.
     */
    readonly values: readonly string[];

    /**
     * Detected record anomalies.
     */
    readonly anomalies: readonly CsvAnomaly[];

    /**
     * True when the record contains no Error
     * or Fatal anomalies.
     */
    readonly valid: boolean;

    /**
     * True when at least one anomaly exists.
     */
    readonly hasAnomalies: boolean;
}

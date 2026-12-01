
import type { CsvReaderOptions } from './csv-reader-options.js';

/**
 * Fully resolved CSV reader configuration.
 *
 * All default values have been applied.
 * Only the escape character remains optional.
 */
export type ResolvedCsvReaderOptions =
    Required<Omit<CsvReaderOptions, 'escape'>> &
    Pick<CsvReaderOptions, 'escape'>;


import { CsvEncoding } from './csv-encoding.js';
import { CsvTrim } from './csv-trim.js';
import { CsvErrorPolicy } from './csv-error-policy.js';

import type {
    ResolvedCsvReaderOptions,
} from './resolved-csv-reader-options.js';

/**
 * Default CSV reader configuration.
 *
 * Must remain synchronized with the native
 * Rust CsvReaderOptions defaults.
 */
export const CSV_READER_DEFAULTS = Object.freeze({
    delimiter: ',',
    quote: '"',

    doubleQuote: true,
    hasHeaders: true,

    encoding: CsvEncoding.Utf8,
    trim: CsvTrim.None,

    errorPolicy: CsvErrorPolicy.ContinueOnError,

    chunkSize: 1000,
    maxColumns: 1024,

    maxFieldBytes: 1024 * 1024,
    maxRecordBytes: 8 * 1024 * 1024,
    maxChunkBytes: 16 * 1024 * 1024,
} satisfies ResolvedCsvReaderOptions);

import {
    CsvError,
    type CsvErrorOptions,
} from './csv-error.js';

import {
    CsvErrorCode,
} from './csv-error-code.js';

/**
 * Invalid CSV reader or source configuration.
 */
export class CsvOptionValidationError extends CsvError {

    public readonly field: string;

    public readonly reason: string;

    public constructor(
        field: string,
        reason: string,
        options: CsvErrorOptions = {},
        message?: string,
    ) {
        super(
            CsvErrorCode.InvalidOption,
            message ?? `Invalid CSV option "${field}": ${reason}`,
            {
                ...options,
                details: {
                    ...options.details,
                    field,
                    reason,
                },
            },
        );

        this.field = field;

        this.reason = reason;
    }
}


/**
 * Error raised when CSV options fail
 * TypeScript-side validation.
 */
export class CsvOptionValidationError extends Error {

    public readonly code = 'CSV_INVALID_OPTION';

    public readonly field: string;

    public readonly reason: string;

    public constructor(
        field: string,
        reason: string,
    ) {
        super(`Invalid CSV option "${field}": ${reason}`);

        this.name = 'CsvOptionValidationError';

        this.field = field;
        this.reason = reason;
    }
}

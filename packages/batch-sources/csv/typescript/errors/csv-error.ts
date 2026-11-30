import type {
    CsvPosition,
} from '../contracts/index.js';

import type {
    CsvErrorCode,
} from './csv-error-code.js';

import type {
    CsvErrorDetails,
} from './csv-error-details.js';

/**
 * Additional information associated
 * with a public CSV error.
 */
export interface CsvErrorOptions {

    readonly position?: CsvPosition;

    readonly details?: CsvErrorDetails;

    readonly cause?: unknown;
}

/**
 * Base class for all public TyORM CSV errors.
 */
export class CsvError extends Error {

    public readonly code: CsvErrorCode;

    public readonly position: CsvPosition | undefined;

    public readonly details: CsvErrorDetails;

    public constructor(
        code: CsvErrorCode,
        message: string,
        options: CsvErrorOptions = {},
    ) {
        super(message, {
            cause: options.cause,
        });

        this.name = new.target.name;

        this.code = code;

        this.position = options.position === undefined
            ? undefined
            : Object.freeze({
                ...options.position,
            });

        this.details = Object.freeze({
            ...options.details,
        });
    }
}

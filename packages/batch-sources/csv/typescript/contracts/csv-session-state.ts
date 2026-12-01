
/**
 * Public lifecycle states of a CSV source.
 */
export const CsvSessionState = {
    Active: 'Active',
    Completed: 'Completed',
    Cancelled: 'Cancelled',
    Failed: 'Failed',
    Closed: 'Closed',
} as const;

export type CsvSessionState =
    typeof CsvSessionState[
        keyof typeof CsvSessionState
    ];

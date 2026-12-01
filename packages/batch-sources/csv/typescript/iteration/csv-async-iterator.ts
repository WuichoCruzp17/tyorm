
import type {
    CsvChunk,
} from '../contracts/index.js';

import {
    CsvSessionBusyError,
} from '../errors/index.js';

/**
 * Internal operations required by the CSV iterator.
 *
 * Keeping this contract independent of CsvSource
 * allows isolated unit testing without NAPI-RS.
 */
export interface CsvIteratorOperations {

    readonly read: () => Promise<CsvChunk | null>;

    readonly release: () => void;
}

/**
 * Pull-based asynchronous iterator for CSV chunks.
 *
 * Features:
 *
 * - No prefetch.
 * - No internal chunk queue.
 * - One pending read at a time.
 * - Idempotent iterator finalization.
 * - Exclusive source ownership while active.
 *
 * Finalizing this iterator does not close
 * the underlying CSV source.
 */
export class CsvAsyncIterator
    implements AsyncIterableIterator<CsvChunk, void, unknown> {

    private finished = false;

    private reading = false;

    public constructor(
        private readonly operations: CsvIteratorOperations,
    ) {}

    // ========================================================
    // Async iterable protocol
    // ========================================================

    public [Symbol.asyncIterator](): this {

        return this;
    }

    // ========================================================
    // Async iterator protocol
    // ========================================================

    /**
     * Requests exactly one chunk from the source.
     */
    public async next(): Promise<
        IteratorResult<CsvChunk, void>
    > {

        if (this.finished) {
            return this.doneResult();
        }

        this.assertNotReading();

        this.reading = true;

        try {

            const chunk = await this.operations.read();

            if (chunk === null) {

                this.finish();

                return this.doneResult();
            }

            return {
                done: false,
                value: chunk,
            };

        } catch (error) {

            this.finish();

            throw error;

        } finally {

            this.reading = false;
        }
    }

    /**
     * Terminates iteration without closing the source.
     *
     * Called automatically by for-await-of when
     * the consumer exits the loop early.
     */
    public async return(): Promise<
        IteratorResult<CsvChunk, void>
    > {

        if (this.finished) {
            return this.doneResult();
        }

        this.assertNotReading();

        this.finish();

        return this.doneResult();
    }

    /**
     * Terminates iteration and propagates
     * the supplied error.
     */
    public async throw(
        error?: unknown,
    ): Promise<IteratorResult<CsvChunk, void>> {

        if (!this.finished) {

            this.assertNotReading();

            this.finish();
        }

        throw error;
    }

    // ========================================================
    // Internal lifecycle
    // ========================================================

    private assertNotReading(): void {

        if (this.reading) {

            throw new CsvSessionBusyError(
                'The CSV iterator already has a pending read',
            );
        }
    }

    private finish(): void {

        if (this.finished) {
            return;
        }

        this.finished = true;

        this.operations.release();
    }

    private doneResult(): IteratorReturnResult<void> {

        return {
            done: true,
            value: undefined,
        };
    }
}

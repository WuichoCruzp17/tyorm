
import {
    CsvCancelledError,
    CsvOptionValidationError,
} from '../errors/index.js';

/**
 * Bridges the standard JavaScript AbortSignal API
 * with an asynchronous CSV cancellation operation.
 *
 * This component does not own the native CSV session.
 */
export class CsvAbortController {

    private attached = false;

    private disposed = false;

    private aborted = false;

    private abortReason: unknown;

    private cancellationPromise: Promise<void> | undefined;

    public constructor(
        private readonly signal: AbortSignal,
        private readonly cancelOperation: () => Promise<void>,
    ) {}

    // ========================================================
    // Validation
    // ========================================================

    public static validate(
        signal: unknown,
    ): asserts signal is AbortSignal | undefined {

        if (signal === undefined) {
            return;
        }

        if (!(signal instanceof AbortSignal)) {

            throw new CsvOptionValidationError(
                'signal',
                'Expected an AbortSignal instance',
            );
        }
    }

    public static createError(
        reason: unknown,
    ): CsvCancelledError {

        const error = new CsvCancelledError(
            'CSV processing was aborted',
        );

        Object.defineProperty(error, 'cause', {
            value: reason,
            writable: true,
            configurable: true,
            enumerable: false,
        });

        return error;
    }

    public static throwIfAborted(
        signal?: AbortSignal,
    ): void {

        if (signal?.aborted) {

            throw this.createError(signal.reason);
        }
    }

    // ========================================================
    // Signal lifecycle
    // ========================================================

    public attach(): void {

        if (this.disposed || this.attached) {
            return;
        }

        this.attached = true;

        this.signal.addEventListener(
            'abort',
            this.handleAbort,
            { once: true },
        );

        // Handles signals aborted before attachment,
        // including cancellation during native open().
        if (this.signal.aborted) {

            this.handleAbort();
        }
    }

    public dispose(): void {

        if (this.disposed) {
            return;
        }

        this.disposed = true;

        this.detach();
    }

    private detach(): void {

        if (!this.attached) {
            return;
        }

        this.signal.removeEventListener(
            'abort',
            this.handleAbort,
        );

        this.attached = false;
    }

    // ========================================================
    // Cancellation
    // ========================================================

    private readonly handleAbort = (): void => {

        if (this.disposed || this.aborted) {
            return;
        }

        this.aborted = true;

        this.abortReason = this.signal.reason;

        this.detach();

        try {

            this.cancellationPromise = Promise.resolve(
                this.cancelOperation(),
            );

        } catch (error) {

            this.cancellationPromise = Promise.reject(
                error,
            );
        }

        // AbortSignal listeners cannot return promises
        // to an awaiting consumer.
        //
        // Observe the rejection immediately while retaining
        // the original rejected promise for explicit callers.
        void this.cancellationPromise.catch(
            () => undefined,
        );
    };

    // ========================================================
    // State
    // ========================================================

    public isAborted(): boolean {

        return this.aborted;
    }

    public reason(): unknown {

        return this.abortReason;
    }

    public throwIfCancellationRequested(): void {

        if (this.aborted) {

            throw CsvAbortController.createError(
                this.abortReason,
            );
        }
    }

    public async waitForCancellation(): Promise<void> {

        await this.cancellationPromise;
    }
}

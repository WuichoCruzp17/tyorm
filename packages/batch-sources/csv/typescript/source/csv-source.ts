
import {
    type CsvSourceOptions,
    type CsvChunk,
    type CsvHeaders,
    type CsvSessionState,
    type CsvSessionStatistics,
} from '../contracts/index.js';

import {
    CsvOptionsValidator,
} from '../validation/index.js';

import {
    CsvOptionValidationError,
    CsvSessionBusyError,
    CsvSessionClosedError,
    CsvCancelledError,
} from '../errors/index.js';

import {
    NativeCsvErrorDecoder,
} from '../errors/native-csv-error-decoder.js';

import {
    NativeCsvSession,
    NativeCsvDtoAdapter,
    type NativeCsvSessionInstance,
    type NativeCsvReaderOptions,
} from '../native/index.js';

import {
    CsvAsyncIterator,
} from '../iteration/index.js';

import {
    CsvAbortController,
} from '../cancellation/index.js';

/**
 * Public TypeScript facade for the native
 * Rust CSV streaming engine.
 *
 * Supports:
 *
 * - Manual chunk reading.
 * - Exclusive asynchronous iteration.
 * - Pull-based backpressure.
 * - Cooperative cancellation.
 * - Standard AbortSignal integration.
 */
export class CsvSource
    implements AsyncIterable<CsvChunk>, AsyncDisposable {

    private readonly session: NativeCsvSessionInstance;

    private iterationOwner: symbol | undefined;

    private abortController: CsvAbortController | undefined;

    private cancellationPromise: Promise<void> | undefined;

    private closePromise: Promise<void> | undefined;

    private closeRequested = false;

    private constructor(
        session: NativeCsvSessionInstance,
    ) {

        this.session = session;
    }

    // ========================================================
    // Factory
    // ========================================================

    public static async open(
        path: string,
        options: CsvSourceOptions = {},
    ): Promise<CsvSource> {

        this.validatePath(path);

        const resolved =
            CsvOptionsValidator.resolve(options);

        const signal = options.signal;

        CsvAbortController.validate(signal);

        CsvAbortController.throwIfAborted(signal);

        const nativeOptions: NativeCsvReaderOptions =
            resolved;

        const session = await this.invokeNative(
            () => NativeCsvSession.open(
                path,
                nativeOptions,
            ),
        );

        const source = new CsvSource(session);

        try {

            source.attachAbortSignal(signal);

            // The signal may have been aborted while
            // the native session was opening.
            if (source.abortController?.isAborted()) {

                await source.abortController
                    .waitForCancellation();

                source.abortController
                    .throwIfCancellationRequested();
            }

            return source;

        } catch (error) {

            try {

                await source.close();

            } catch (closeError) {

                throw new AggregateError(
                    [error, closeError],
                    'CSV source initialization and cleanup failed',
                    { cause: error },
                );
            }

            throw error;
        }
    }

    // ========================================================
    // Async iterable protocol
    // ========================================================

    /**
     * Creates an exclusive asynchronous iterator.
     *
     * Iteration consumes the current source cursor.
     * Finalizing an iterator does not close the source.
     */
    public [Symbol.asyncIterator]():
        AsyncIterableIterator<CsvChunk, void, unknown> {

        this.assertNotClosed();

        if (
            this.iterationOwner !== undefined
            || this.isBusy()
        ) {

            throw new CsvSessionBusyError(
                'The CSV source already has an active consumer or operation',
            );
        }

        const owner = Symbol('CsvIterationOwner');

        this.iterationOwner = owner;

        return new CsvAsyncIterator({

            read: () => this.readChunk(owner),

            release: () => this.releaseIteration(owner),
        });
    }

    // ========================================================
    // Data operations
    // ========================================================

    public async nextChunk(): Promise<CsvChunk | null> {

        return this.readChunk();
    }

    public async headers(): Promise<CsvHeaders | null> {

        const native = await CsvSource.invokeNative(
            () => this.session.headers(),
        );

        if (native == null) {
            return null;
        }

        return NativeCsvDtoAdapter.toHeaders(native);
    }

    public async statistics(): Promise<CsvSessionStatistics> {

        const native = await CsvSource.invokeNative(
            () => this.session.statistics(),
        );

        return NativeCsvDtoAdapter.toStatistics(native);
    }

    public async state(): Promise<CsvSessionState> {

        const native = await CsvSource.invokeNative(
            () => this.session.state(),
        );

        return NativeCsvDtoAdapter.toState(native);
    }

    // ========================================================
    // Control operations
    // ========================================================

    /**
     * Requests cooperative cancellation.
     *
     * Concurrent callers share the same native
     * cancellation operation.
     */
    public cancel(): Promise<void> {

        if (this.closeRequested) {

            return this.closePromise
                ?? Promise.resolve();
        }

        if (this.cancellationPromise !== undefined) {

            return this.cancellationPromise;
        }

        this.cancellationPromise = CsvSource.invokeNative(
            () => this.session.cancel(),
        );

        return this.cancellationPromise;
    }

    /**
     * Closes the native session and removes
     * the AbortSignal listener.
     *
     * Concurrent callers share the same close operation.
     */
    /**
 * Closes the native CSV session.
 *
 * Guarantees:
 *
 * - Prevents new data reads immediately.
 * - Releases asynchronous iteration ownership.
 * - Removes the AbortSignal listener.
 * - Coalesces concurrent close and disposal requests.
 * - Preserves native cleanup errors.
 *
 * Closing is terminal and cannot be reversed.
 */
    public close(): Promise<void> {

        if (this.closePromise !== undefined) {

            return this.closePromise;
        }

        this.closeRequested = true;

        // A closed source must not retain an iteration owner.
        this.iterationOwner = undefined;

        // Prevent future signal-driven cancellation requests.
        this.abortController?.dispose();

        this.closePromise = CsvSource.invokeNative(
            () => this.session.close(),
        );

        return this.closePromise;
    }

    /**
 * Implements the explicit resource management protocol.
 *
 * Automatically invoked when an await-using declaration
 * leaves its lexical scope.
 *
 * Disposal shares the same native close operation as
 * explicit close() calls.
 */
    public [Symbol.asyncDispose](): Promise<void> {

        return this.close();
    }
    public isBusy(): boolean {

        try {

            return this.session.isBusy();

        } catch (error) {

            throw NativeCsvErrorDecoder.decode(error);
        }
    }

    // ========================================================
    // AbortSignal integration
    // ========================================================

    private attachAbortSignal(
        signal?: AbortSignal,
    ): void {

        if (signal === undefined) {
            return;
        }

        this.abortController = new CsvAbortController(
            signal,
            () => this.cancel(),
        );

        this.abortController.attach();
    }

    /**
     * Prevents new reads after signal cancellation.
     *
     * Native cancellation failures take precedence
     * over synthetic cancellation errors.
     */
    private async assertNotAborted(): Promise<void> {

        const controller = this.abortController;

        if (!controller?.isAborted()) {
            return;
        }

        await controller.waitForCancellation();

        controller.throwIfCancellationRequested();
    }

    // ========================================================
    // Internal iteration ownership
    // ========================================================

    private releaseIteration(
        owner: symbol,
    ): void {

        if (this.iterationOwner === owner) {

            this.iterationOwner = undefined;
        }
    }

    private assertReadOwnership(
        owner?: symbol,
    ): void {

        if (this.iterationOwner !== owner) {

            throw new CsvSessionBusyError(
                'The CSV source is owned by another consumer',
            );
        }
    }

    private async readChunk(
        owner?: symbol,
    ): Promise<CsvChunk | null> {

        this.assertNotClosed();

        this.assertReadOwnership(owner);

        if (this.abortController?.isAborted()) {

            await this.assertNotAborted();
        }

        try {

            const native = await CsvSource.invokeNative(
                () => this.session.nextChunk(),
            );

            if (native == null) {

                this.abortController?.dispose();

                return null;
            }

            return NativeCsvDtoAdapter.toChunk(native);

        } catch (error) {

            if (
                error instanceof CsvCancelledError
                && this.abortController?.isAborted()
            ) {

                Object.defineProperty(error, 'abortReason', {
                    value: this.abortController.reason(),
                    configurable: true,
                    enumerable: false,
                });
            }

            throw error;
        }
    }

    // ========================================================
    // Internal validation
    // ========================================================

    private static validatePath(
        path: unknown,
    ): asserts path is string {

        if (
            typeof path !== 'string'
            || path.trim().length === 0
        ) {

            throw new CsvOptionValidationError(
                'path',
                'Expected a non-empty file path',
            );
        }

        if (path.includes('\0')) {

            throw new CsvOptionValidationError(
                'path',
                'File paths must not contain NUL characters',
            );
        }
    }

    /**
 * Prevents operations that require an open source
 * after terminal closure has been requested.
 */
    private assertNotClosed(): void {

        if (this.closeRequested) {

            throw new CsvSessionClosedError(
                'The CSV source is closed',
            );
        }
    }

    // ========================================================
    // Native error boundary
    // ========================================================

    private static async invokeNative<T>(
        operation: () => T | Promise<T>,
    ): Promise<T> {

        try {

            return await operation();

        } catch (error) {

            throw NativeCsvErrorDecoder.decode(error);
        }
    }
}

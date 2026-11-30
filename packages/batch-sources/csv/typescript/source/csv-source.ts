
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
} from '../errors/index.js';

import {
    NativeCsvErrorDecoder,
} from '../errors/native-csv-error-decoder.js';

import {
    NativeCsvSession,
    NativeCsvDtoAdapter,
    type NativeCsvReaderOptions,
} from '../native/index.js';

import {
    CsvAsyncIterator,
} from '../iteration/index.js';

/**
 * Public TypeScript facade for the native
 * Rust CSV streaming engine.
 *
 * Supports both manual chunk reading and
 * pull-based asynchronous iteration.
 *
 * Each CsvSource owns a single native session
 * and allows only one active iteration owner.
 */
export class CsvSource implements AsyncIterable<CsvChunk> {

    private readonly session: NativeCsvSession;

    private iterationOwner: symbol | undefined;

    private constructor(
        session: NativeCsvSession,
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

        // AbortSignal support belongs to phase 10.5.6.
        if (options.signal !== undefined) {

            throw new CsvOptionValidationError(
                'signal',
                'AbortSignal is not supported yet',
            );
        }

        const nativeOptions: NativeCsvReaderOptions =
            resolved;

        const session = await this.invokeNative(
            () => NativeCsvSession.open(
                path,
                nativeOptions,
            ),
        );

        return new CsvSource(session);
    }

    // ========================================================
    // Async iterable protocol
    // ========================================================

    /**
     * Creates an exclusive asynchronous iterator.
     *
     * The iterator consumes the current source cursor.
     * It does not rewind or reopen the CSV file.
     *
     * The source remains open when iteration finishes.
     */
    public [Symbol.asyncIterator]():
        AsyncIterableIterator<CsvChunk, void, unknown> {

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

    /**
     * Reads a chunk manually.
     *
     * Manual reads are rejected while an
     * asynchronous iterator owns the source.
     */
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

    public async cancel(): Promise<void> {

        await CsvSource.invokeNative(
            () => this.session.cancel(),
        );
    }

    public async close(): Promise<void> {

        await CsvSource.invokeNative(
            () => this.session.close(),
        );
    }

    /**
     * Reports native operation activity.
     *
     * An iterator can own the source while
     * the native session is idle.
     */
    public isBusy(): boolean {

        try {

            return this.session.isBusy();

        } catch (error) {

            throw NativeCsvErrorDecoder.decode(error);
        }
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

    /**
     * Shared reading path for manual and
     * asynchronous iterator consumption.
     */
    private async readChunk(
        owner?: symbol,
    ): Promise<CsvChunk | null> {

        this.assertReadOwnership(owner);

        const native = await CsvSource.invokeNative(
            () => this.session.nextChunk(),
        );

        if (native == null) {
            return null;
        }

        return NativeCsvDtoAdapter.toChunk(native);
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

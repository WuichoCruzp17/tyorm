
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
} from '../errors/index.js';

import {
    NativeCsvErrorDecoder,
} from '../errors/native-csv-error-decoder.js';

import {
    NativeCsvSession,
    NativeCsvDtoAdapter,
    type NativeCsvReaderOptions,
} from '../native/index.js';

/**
 * Public TypeScript facade for the native
 * Rust CSV streaming engine.
 *
 * Each CsvSource owns a single native CSV session.
 */
export class CsvSource {

    private readonly session: NativeCsvSession;

    private constructor(
        session: NativeCsvSession,
    ) {
        this.session = session;
    }

    // ========================================================
    // Factory
    // ========================================================

    /**
     * Opens a CSV file using the native Rust engine.
     */
    public static async open(
        path: string,
        options: CsvSourceOptions = {},
    ): Promise<CsvSource> {

        this.validatePath(path);

        const resolved =
            CsvOptionsValidator.resolve(options);

        // AbortSignal integration will be implemented
        // in phase 10.5.6.
        //
        // Reject it explicitly instead of silently
        // ignoring a cancellation request.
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
    // Data operations
    // ========================================================

    /**
     * Reads the next available CSV chunk.
     *
     * Returns null when the source reaches EOF.
     */
    public async nextChunk(): Promise<CsvChunk | null> {

        const native = await CsvSource.invokeNative(
            () => this.session.nextChunk(),
        );

        if (native == null) {
            return null;
        }

        return NativeCsvDtoAdapter.toChunk(native);
    }

    /**
     * Returns the resolved CSV header metadata.
     *
     * Returns null when headers are disabled
     * or unavailable.
     */
    public async headers(): Promise<CsvHeaders | null> {

        const native = await CsvSource.invokeNative(
            () => this.session.headers(),
        );

        if (native == null) {
            return null;
        }

        return NativeCsvDtoAdapter.toHeaders(native);
    }

    /**
     * Returns a snapshot of the native
     * session statistics.
     */
    public async statistics(): Promise<CsvSessionStatistics> {

        const native = await CsvSource.invokeNative(
            () => this.session.statistics(),
        );

        return NativeCsvDtoAdapter.toStatistics(
            native,
        );
    }

    /**
     * Returns the current native session state.
     */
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
     */
    public async cancel(): Promise<void> {

        await CsvSource.invokeNative(
            () => this.session.cancel(),
        );
    }

    /**
     * Closes the underlying native session.
     *
     * Repeated calls are supported by the
     * native session lifecycle.
     */
    public async close(): Promise<void> {

        await CsvSource.invokeNative(
            () => this.session.close(),
        );
    }

    /**
     * Indicates whether the native session
     * currently holds an operation guard.
     */
    public isBusy(): boolean {

        try {
            return this.session.isBusy();
        } catch (error) {
            throw NativeCsvErrorDecoder.decode(error);
        }
    }

    // ========================================================
    // Internal helpers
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
     * Captures both synchronous native exceptions
     * and asynchronous promise rejections.
     */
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

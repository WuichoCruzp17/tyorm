
import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';

function createResource(
    dispose: () => Promise<void> =
        async () => undefined,
): AsyncDisposable {

    return {
        [Symbol.asyncDispose]: dispose,
    };
}

describe('Asynchronous resource management', () => {

    it('should dispose resources after normal completion', async () => {

        const dispose = vi.fn(async () => undefined);

        async function execute(): Promise<void> {

            await using resource = createResource(dispose);

            expect(resource).toBeDefined();

            expect(dispose).not.toHaveBeenCalled();
        }

        await execute();

        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it('should dispose resources after an early return', async () => {

        const dispose = vi.fn(async () => undefined);

        async function execute(): Promise<number> {

            await using resource = createResource(dispose);

            expect(resource).toBeDefined();

            return 42;
        }

        expect(await execute()).toBe(42);

        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it('should dispose resources after an exception', async () => {

        const dispose = vi.fn(async () => undefined);

        const originalError = new Error(
            'Processing failed',
        );

        async function execute(): Promise<void> {

            await using resource = createResource(dispose);

            expect(resource).toBeDefined();

            throw originalError;
        }

        await expect(
            execute(),
        ).rejects.toBe(originalError);

        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it('should propagate cleanup errors', async () => {

        const cleanupError = new Error(
            'Cleanup failed',
        );

        async function execute(): Promise<void> {

            await using resource = createResource(
                async () => {
                    throw cleanupError;
                },
            );

            expect(resource).toBeDefined();
        }

        await expect(
            execute(),
        ).rejects.toBe(cleanupError);
    });

    it('should preserve processing and cleanup errors', async () => {

        const processingError = new Error(
            'Processing failed',
        );

        const cleanupError = new Error(
            'Cleanup failed',
        );

        async function execute(): Promise<void> {

            await using resource = createResource(
                async () => {
                    throw cleanupError;
                },
            );

            expect(resource).toBeDefined();

            throw processingError;
        }

        await expect(
            execute(),
        ).rejects.toMatchObject({

            name: 'SuppressedError',

            error: cleanupError,

            suppressed: processingError,
        });
    });

    it('should await asynchronous cleanup', async () => {

        let complete!: () => void;

        let started!: () => void;

        const pending = new Promise<void>(
            resolve => {
                complete = resolve;
            },
        );

        const entered = new Promise<void>(
            resolve => {
                started = resolve;
            },
        );

        let finished = false;

        async function execute(): Promise<void> {

            await using resource = createResource(
                async () => {

                    started();

                    await pending;
                },
            );

            expect(resource).toBeDefined();
        }

        const execution = execute().then(() => {

            finished = true;
        });

        await entered;

        try {

            expect(finished).toBe(false);

        } finally {

            complete();

            await execution;
        }

        expect(finished).toBe(true);
    });

    it('should dispose resources in reverse declaration order', async () => {

        const order: string[] = [];

        async function execute(): Promise<void> {

            await using first = createResource(
                async () => {
                    order.push('first');
                },
            );

            await using second = createResource(
                async () => {
                    order.push('second');
                },
            );

            expect(first).toBeDefined();

            expect(second).toBeDefined();
        }

        await execute();

        expect(order).toEqual([
            'second',
            'first',
        ]);
    });

    it('should dispose remaining resources after a cleanup failure', async () => {

        const firstDispose = vi.fn(
            async () => undefined,
        );

        const cleanupError = new Error(
            'Second cleanup failed',
        );

        async function execute(): Promise<void> {

            await using first = createResource(
                firstDispose,
            );

            await using second = createResource(
                async () => {
                    throw cleanupError;
                },
            );

            expect(first).toBeDefined();

            expect(second).toBeDefined();
        }

        await expect(
            execute(),
        ).rejects.toBe(cleanupError);

        expect(firstDispose).toHaveBeenCalledTimes(1);
    });
});


import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import {
    CsvCancelledError,
    CsvOptionValidationError,
} from '../typescript/errors/index.js';

import {
    CsvAbortController,
} from '../typescript/cancellation/index.js';

describe('CsvAbortController', () => {

    it('should accept undefined signals', () => {

        expect(
            () => CsvAbortController.validate(undefined),
        ).not.toThrow();
    });

    it('should accept AbortSignal instances', () => {

        const controller = new AbortController();

        expect(
            () => CsvAbortController.validate(
                controller.signal,
            ),
        ).not.toThrow();
    });

    it.each([
        { value: null },
        { value: true },
        { value: 123 },
        { value: 'signal' },
        { value: {} },
        { value: [] },
        { value: { aborted: false } },
    ])('should reject invalid signals: $value', ({ value }) => {

        expect(
            () => CsvAbortController.validate(value),
        ).toThrow(CsvOptionValidationError);
    });

    it('should not reject an active signal', () => {

        const controller = new AbortController();

        expect(
            () => CsvAbortController.throwIfAborted(
                controller.signal,
            ),
        ).not.toThrow();
    });

    it('should reject an already aborted signal', () => {

        const controller = new AbortController();

        controller.abort();

        expect(
            () => CsvAbortController.throwIfAborted(
                controller.signal,
            ),
        ).toThrow(CsvCancelledError);
    });

    it('should preserve the original abort reason', () => {

        const reason = new Error('Batch cancelled');

        const error = CsvAbortController.createError(
            reason,
        );

        expect(error).toBeInstanceOf(CsvCancelledError);

        expect(error.cause).toBe(reason);
    });

    it('should not cancel when constructed', () => {

        const controller = new AbortController();

        const cancel = vi.fn(async () => undefined);

        new CsvAbortController(
            controller.signal,
            cancel,
        );

        expect(cancel).not.toHaveBeenCalled();
    });

    it('should not cancel when attaching an active signal', () => {

        const controller = new AbortController();

        const cancel = vi.fn(async () => undefined);

        const bridge = new CsvAbortController(
            controller.signal,
            cancel,
        );

        bridge.attach();

        expect(cancel).not.toHaveBeenCalled();

        expect(bridge.isAborted()).toBe(false);

        bridge.dispose();
    });

    it('should invoke cancellation when the signal aborts', async () => {

        const controller = new AbortController();

        const cancel = vi.fn(async () => undefined);

        const bridge = new CsvAbortController(
            controller.signal,
            cancel,
        );

        bridge.attach();

        controller.abort('Stopped');

        await bridge.waitForCancellation();

        expect(cancel).toHaveBeenCalledTimes(1);

        expect(bridge.isAborted()).toBe(true);

        expect(bridge.reason()).toBe('Stopped');
    });

    it('should detect abortion before attachment', async () => {

        const controller = new AbortController();

        const cancel = vi.fn(async () => undefined);

        const bridge = new CsvAbortController(
            controller.signal,
            cancel,
        );

        controller.abort();

        bridge.attach();

        await bridge.waitForCancellation();

        expect(cancel).toHaveBeenCalledTimes(1);
    });

    it('should make attachment idempotent', async () => {

        const controller = new AbortController();

        const cancel = vi.fn(async () => undefined);

        const bridge = new CsvAbortController(
            controller.signal,
            cancel,
        );

        bridge.attach();

        bridge.attach();

        controller.abort();

        await bridge.waitForCancellation();

        expect(cancel).toHaveBeenCalledTimes(1);
    });

    it('should invoke cancellation only once', async () => {

        const controller = new AbortController();

        const cancel = vi.fn(async () => undefined);

        const bridge = new CsvAbortController(
            controller.signal,
            cancel,
        );

        bridge.attach();

        controller.abort('First');

        controller.abort('Second');

        await bridge.waitForCancellation();

        expect(cancel).toHaveBeenCalledTimes(1);

        expect(bridge.reason()).toBe('First');
    });

    it('should remove the listener after cancellation', async () => {

        const controller = new AbortController();

        const remove = vi.spyOn(
            controller.signal,
            'removeEventListener',
        );

        const bridge = new CsvAbortController(
            controller.signal,
            async () => undefined,
        );

        bridge.attach();

        controller.abort();

        await bridge.waitForCancellation();

        expect(remove).toHaveBeenCalledTimes(1);

        expect(remove.mock.calls[0]?.[0]).toBe('abort');
    });

    it('should remove the listener on disposal', () => {

        const controller = new AbortController();

        const remove = vi.spyOn(
            controller.signal,
            'removeEventListener',
        );

        const bridge = new CsvAbortController(
            controller.signal,
            async () => undefined,
        );

        bridge.attach();

        bridge.dispose();

        expect(remove).toHaveBeenCalledTimes(1);
    });

    it('should not cancel after disposal', () => {

        const controller = new AbortController();

        const cancel = vi.fn(async () => undefined);

        const bridge = new CsvAbortController(
            controller.signal,
            cancel,
        );

        bridge.attach();

        bridge.dispose();

        controller.abort();

        expect(cancel).not.toHaveBeenCalled();

        expect(bridge.isAborted()).toBe(false);
    });

    it('should not attach after disposal', () => {

        const controller = new AbortController();

        const cancel = vi.fn(async () => undefined);

        const bridge = new CsvAbortController(
            controller.signal,
            cancel,
        );

        bridge.dispose();

        bridge.attach();

        controller.abort();

        expect(cancel).not.toHaveBeenCalled();
    });

    it('should make disposal idempotent', () => {

        const controller = new AbortController();

        const remove = vi.spyOn(
            controller.signal,
            'removeEventListener',
        );

        const bridge = new CsvAbortController(
            controller.signal,
            async () => undefined,
        );

        bridge.attach();

        bridge.dispose();

        bridge.dispose();

        expect(remove).toHaveBeenCalledTimes(1);
    });

    it('should preserve asynchronous cancellation failures', async () => {

        const controller = new AbortController();

        const originalError = new Error(
            'Native cancellation failed',
        );

        const bridge = new CsvAbortController(
            controller.signal,
            async () => {
                throw originalError;
            },
        );

        bridge.attach();

        controller.abort();

        await expect(
            bridge.waitForCancellation(),
        ).rejects.toBe(originalError);
    });

    it('should preserve synchronous cancellation failures', async () => {

        const controller = new AbortController();

        const originalError = new Error(
            'Native cancellation failed',
        );

        const bridge = new CsvAbortController(
            controller.signal,
            () => {
                throw originalError;
            },
        );

        bridge.attach();

        expect(
            () => controller.abort(),
        ).not.toThrow();

        await expect(
            bridge.waitForCancellation(),
        ).rejects.toBe(originalError);
    });

    it('should wait for pending cancellation', async () => {

        const controller = new AbortController();

        let complete!: () => void;

        const pending = new Promise<void>(
            resolve => {
                complete = resolve;
            },
        );

        const bridge = new CsvAbortController(
            controller.signal,
            () => pending,
        );

        bridge.attach();

        controller.abort();

        let completed = false;

        const waiting = bridge
            .waitForCancellation()
            .then(() => {
                completed = true;
            });

        await Promise.resolve();

        expect(completed).toBe(false);

        complete();

        await waiting;

        expect(completed).toBe(true);
    });

    it('should preserve abort state after disposal', async () => {

        const controller = new AbortController();

        const bridge = new CsvAbortController(
            controller.signal,
            async () => undefined,
        );

        bridge.attach();

        controller.abort('Stopped');

        await bridge.waitForCancellation();

        bridge.dispose();

        expect(bridge.isAborted()).toBe(true);

        expect(bridge.reason()).toBe('Stopped');

        expect(
            () => bridge.throwIfCancellationRequested(),
        ).toThrow(CsvCancelledError);
    });

    it('should support combined signals', async () => {

        const first = new AbortController();

        const second = new AbortController();

        const signal = AbortSignal.any([
            first.signal,
            second.signal,
        ]);

        const cancel = vi.fn(async () => undefined);

        const bridge = new CsvAbortController(
            signal,
            cancel,
        );

        bridge.attach();

        second.abort('Second controller');

        first.abort('First controller');

        await bridge.waitForCancellation();

        expect(cancel).toHaveBeenCalledTimes(1);

        expect(bridge.reason()).toBe(
            'Second controller',
        );
    });
});

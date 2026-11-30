use std::sync::{Arc, Barrier};

use std::thread;

use tyorm_batch_csv::CsvCancellationToken;

use tyorm_batch_csv::bindings::{NativeControlState, NativeCsvErrorCode, NativeSessionControl};

// ============================================================
// Fixtures
// ============================================================

fn create_control() -> NativeSessionControl {
    NativeSessionControl::new(CsvCancellationToken::new())
}

// ============================================================
// Initialization
// ============================================================

#[test]
fn should_initialize_in_idle_state() {
    let control = create_control();

    assert_eq!(control.state(), NativeControlState::Idle,);
}

#[test]
fn should_initialize_without_busy_state() {
    let control = create_control();

    assert!(!control.is_busy());
}

#[test]
fn should_initialize_without_close_request() {
    let control = create_control();

    assert!(!control.is_close_requested());
    assert!(!control.is_closed());
}

#[test]
fn should_initialize_without_cancellation() {
    let control = create_control();

    assert!(!control.is_cancellation_requested());
}

// ============================================================
// Operation acquisition
// ============================================================

#[test]
fn should_acquire_operation() {
    let control = create_control();

    let _guard = control.acquire_operation().unwrap();

    assert_eq!(control.state(), NativeControlState::Busy,);

    assert!(control.is_busy());
}

#[test]
fn should_reject_second_operation() {
    let control = create_control();

    let _guard = control.acquire_operation().unwrap();

    let error = control.acquire_operation().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionBusy,);
}

#[test]
fn should_release_operation_on_drop() {
    let control = create_control();

    let guard = control.acquire_operation().unwrap();

    drop(guard);

    assert_eq!(control.state(), NativeControlState::Idle,);
}

#[test]
fn should_allow_operation_after_release() {
    let control = create_control();

    let first = control.acquire_operation().unwrap();

    drop(first);

    let second = control.acquire_operation();

    assert!(second.is_ok());
}

#[test]
fn should_release_operation_on_scope_exit() {
    let control = create_control();

    {
        let _guard = control.acquire_operation().unwrap();

        assert!(control.is_busy());
    }

    assert!(!control.is_busy());
}

#[test]
fn should_release_operation_after_unwind() {
    let control = create_control();

    let shared = control.clone();

    let result = std::panic::catch_unwind(move || {
        let _guard = shared.acquire_operation().unwrap();

        panic!("Simulated operation failure");
    });

    assert!(result.is_err());

    assert_eq!(control.state(), NativeControlState::Idle,);
}

// ============================================================
// Cancellation
// ============================================================

#[test]
fn should_request_cancellation() {
    let control = create_control();

    control.request_cancel();

    assert!(control.is_cancellation_requested());
}

#[test]
fn should_allow_repeated_cancellation() {
    let control = create_control();

    control.request_cancel();
    control.request_cancel();

    assert!(control.is_cancellation_requested());
}

#[test]
fn should_cancel_while_operation_is_active() {
    let control = create_control();

    let _guard = control.acquire_operation().unwrap();

    control.request_cancel();

    assert!(control.is_cancellation_requested());

    assert_eq!(control.state(), NativeControlState::Busy,);
}

#[test]
fn should_share_external_cancellation_token() {
    let token = CsvCancellationToken::new();

    let control = NativeSessionControl::new(token.clone());

    token.cancel();

    assert!(control.is_cancellation_requested());
}

#[test]
fn should_propagate_cancellation_to_external_token() {
    let token = CsvCancellationToken::new();

    let control = NativeSessionControl::new(token.clone());

    control.request_cancel();

    assert!(token.is_cancelled());
}

// ============================================================
// Close requests
// ============================================================

#[test]
fn should_request_close_from_idle_state() {
    let control = create_control();

    control.request_close();

    assert_eq!(control.state(), NativeControlState::CloseRequested,);

    assert!(control.is_close_requested());

    assert!(!control.is_busy());
}

#[test]
fn should_request_close_from_busy_state() {
    let control = create_control();

    let _guard = control.acquire_operation().unwrap();

    control.request_close();

    assert_eq!(control.state(), NativeControlState::BusyClosing,);

    assert!(control.is_busy());

    assert!(control.is_close_requested());
}

#[test]
fn should_request_cancellation_when_closing() {
    let control = create_control();

    control.request_close();

    assert!(control.is_cancellation_requested());
}

#[test]
fn should_allow_repeated_close_requests() {
    let control = create_control();

    control.request_close();
    control.request_close();

    assert_eq!(control.state(), NativeControlState::CloseRequested,);
}

#[test]
fn should_reject_operation_after_close_request() {
    let control = create_control();

    control.request_close();

    let error = control.acquire_operation().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
}

#[test]
fn should_preserve_close_request_after_operation_release() {
    let control = create_control();

    let guard = control.acquire_operation().unwrap();

    control.request_close();

    drop(guard);

    assert_eq!(control.state(), NativeControlState::CloseRequested,);
}

// ============================================================
// Close acquisition
// ============================================================

#[test]
fn should_not_acquire_close_without_request() {
    let control = create_control();

    assert!(control.try_acquire_close().is_none());
}

#[test]
fn should_not_acquire_close_while_operation_is_active() {
    let control = create_control();

    let _guard = control.acquire_operation().unwrap();

    control.request_close();

    assert!(control.try_acquire_close().is_none());
}

#[test]
fn should_acquire_close_after_operation_release() {
    let control = create_control();

    let operation = control.acquire_operation().unwrap();

    control.request_close();

    drop(operation);

    let _close = control.try_acquire_close().unwrap();

    assert_eq!(control.state(), NativeControlState::Closing,);
}

#[test]
fn should_reject_second_close_acquisition() {
    let control = create_control();

    control.request_close();

    let _close = control.try_acquire_close().unwrap();

    assert!(control.try_acquire_close().is_none());
}

#[test]
fn should_complete_close() {
    let control = create_control();

    control.request_close();

    let close = control.try_acquire_close().unwrap();

    close.complete();

    assert_eq!(control.state(), NativeControlState::Closed,);

    assert!(control.is_closed());

    assert!(!control.is_busy());
}

#[test]
fn should_restore_close_requested_when_guard_is_dropped() {
    let control = create_control();

    control.request_close();

    let close = control.try_acquire_close().unwrap();

    drop(close);

    assert_eq!(control.state(), NativeControlState::CloseRequested,);

    assert!(control.try_acquire_close().is_some());
}

#[test]
fn should_reject_operation_after_completed_close() {
    let control = create_control();

    control.request_close();

    control.try_acquire_close().unwrap().complete();

    let error = control.acquire_operation().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
}

// ============================================================
// Shared ownership and concurrency
// ============================================================

#[test]
fn should_share_control_state_between_clones() {
    let control = create_control();

    let cloned = control.clone();

    let operation = control.acquire_operation().unwrap();

    assert!(cloned.is_busy());

    cloned.request_close();

    assert_eq!(control.state(), NativeControlState::BusyClosing,);

    drop(operation);

    assert_eq!(cloned.state(), NativeControlState::CloseRequested,);

    cloned.try_acquire_close().unwrap().complete();

    assert!(control.is_closed());
}

#[test]
fn should_allow_only_one_operation_across_threads() {
    const THREAD_COUNT: usize = 8;

    let control = create_control();

    let start = Arc::new(Barrier::new(THREAD_COUNT));

    let finish = Arc::new(Barrier::new(THREAD_COUNT));

    let mut threads = Vec::new();

    for _ in 0..THREAD_COUNT {
        let control = control.clone();

        let start = start.clone();

        let finish = finish.clone();

        threads.push(thread::spawn(move || {
            start.wait();

            let operation = control.acquire_operation();

            let acquired = operation.is_ok();

            finish.wait();

            drop(operation);

            acquired
        }));
    }

    let acquired_count = threads
        .into_iter()
        .map(|handle| handle.join().unwrap())
        .filter(|acquired| *acquired)
        .count();

    assert_eq!(acquired_count, 1);

    assert_eq!(control.state(), NativeControlState::Idle,);
}

// ============================================================
// Basic race condition regression tests
// ============================================================

#[test]
fn should_allow_only_one_close_guard_across_threads() {
    const THREAD_COUNT: usize = 8;

    let control = create_control();

    control.request_close();

    let start = Arc::new(Barrier::new(THREAD_COUNT));

    let finish = Arc::new(Barrier::new(THREAD_COUNT));

    let mut threads = Vec::new();

    for _ in 0..THREAD_COUNT {
        let control = control.clone();

        let start = start.clone();

        let finish = finish.clone();

        threads.push(thread::spawn(move || {
            start.wait();

            let guard = control.try_acquire_close();

            let acquired = guard.is_some();

            finish.wait();

            if let Some(guard) = guard {
                guard.complete();
            }

            acquired
        }));
    }

    let acquired_count = threads
        .into_iter()
        .map(|handle| handle.join().unwrap())
        .filter(|acquired| *acquired)
        .count();

    assert_eq!(acquired_count, 1);

    assert!(control.is_closed());
}

#[test]
fn should_preserve_close_request_during_concurrent_release() {
    let control = create_control();

    let operation = control.acquire_operation().unwrap();

    let barrier = Arc::new(Barrier::new(2));

    let shared = control.clone();

    let worker_barrier = barrier.clone();

    let worker = thread::spawn(move || {
        worker_barrier.wait();

        shared.request_close();
    });

    barrier.wait();

    drop(operation);

    worker.join().unwrap();

    assert_eq!(control.state(), NativeControlState::CloseRequested,);

    assert!(control.is_cancellation_requested());
}

#[test]
fn should_restore_close_request_after_unwind() {
    let control = create_control();

    control.request_close();

    let shared = control.clone();

    let result = std::panic::catch_unwind(move || {
        let _close = shared.try_acquire_close().unwrap();

        panic!("Simulated close failure");
    });

    assert!(result.is_err());

    assert_eq!(control.state(), NativeControlState::CloseRequested,);

    control.try_acquire_close().unwrap().complete();

    assert!(control.is_closed());
}

#[test]
fn should_keep_independent_controllers_isolated() {
    let first = create_control();

    let second = create_control();

    let _first_operation = first.acquire_operation().unwrap();

    first.request_close();

    assert!(first.is_busy());

    assert!(first.is_close_requested());

    assert!(first.is_cancellation_requested());

    assert_eq!(second.state(), NativeControlState::Idle,);

    assert!(!second.is_close_requested());

    assert!(!second.is_cancellation_requested());

    assert!(second.acquire_operation().is_ok());
}

#[test]
fn should_acquire_metadata_from_idle_state() {
    let control = create_control();

    let guard = control.acquire_metadata_operation().unwrap();

    assert_eq!(control.state(), NativeControlState::Busy,);

    drop(guard);

    assert_eq!(control.state(), NativeControlState::Idle,);
}

#[test]
fn should_acquire_metadata_after_close() {
    let control = create_control();

    control.request_close();

    control.try_acquire_close().unwrap().complete();

    let guard = control.acquire_metadata_operation().unwrap();

    assert_eq!(control.state(), NativeControlState::ClosedBusy,);

    assert!(control.is_closed());

    assert!(control.is_busy());

    drop(guard);

    assert_eq!(control.state(), NativeControlState::Closed,);
}

#[test]
fn should_reject_concurrent_closed_metadata_operations() {
    let control = create_control();

    control.request_close();

    control.try_acquire_close().unwrap().complete();

    let _guard = control.acquire_metadata_operation().unwrap();

    let error = control.acquire_metadata_operation().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionBusy,);
}

#[test]
fn should_reject_read_during_closed_metadata_operation() {
    let control = create_control();

    control.request_close();

    control.try_acquire_close().unwrap().complete();

    let _guard = control.acquire_metadata_operation().unwrap();

    let error = control.acquire_operation().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
}

#[test]
fn should_reject_metadata_during_close_request() {
    let control = create_control();

    control.request_close();

    let error = control.acquire_metadata_operation().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
}

#[test]
fn should_preserve_closed_busy_on_repeated_close_request() {
    let control = create_control();

    control.request_close();

    control.try_acquire_close().unwrap().complete();

    let guard = control.acquire_metadata_operation().unwrap();

    control.request_close();

    assert_eq!(control.state(), NativeControlState::ClosedBusy,);

    drop(guard);

    assert!(control.is_closed());

    assert!(!control.is_busy());
}

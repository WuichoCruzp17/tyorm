use std::io::Write;
use std::sync::{Arc, Barrier};
use std::thread;

use tempfile::NamedTempFile;

use tyorm_batch_csv::{CsvReaderOptions, CsvSessionState};

use tyorm_batch_csv::bindings::{
    NativeControlState, NativeCsvErrorCode, session_handle::NativeSessionHandle,
};

// ============================================================
// Fixtures
// ============================================================

fn create_session(options: CsvReaderOptions) -> (NamedTempFile, NativeSessionHandle) {
    let mut file = NamedTempFile::new().unwrap();

    file.write_all(b"id,name\n1,Alice\n2,Bob\n3,Charlie\n")
        .unwrap();

    file.flush().unwrap();

    let handle = NativeSessionHandle::open(file.path(), options).unwrap();

    (file, handle)
}

fn default_session() -> (NamedTempFile, NativeSessionHandle) {
    create_session(CsvReaderOptions::default())
}

// ============================================================
// Close requests
// ============================================================

#[test]
fn should_request_close_without_operation() {
    let (_file, handle) = default_session();

    handle.request_close();

    assert!(handle.is_close_requested());

    assert!(handle.is_cancellation_requested());

    assert_eq!(handle.control_state(), NativeControlState::CloseRequested,);
}

#[test]
fn should_request_close_while_busy() {
    let (_file, handle) = default_session();

    let _guard = handle.acquire_operation().unwrap();

    handle.request_close();

    assert_eq!(handle.control_state(), NativeControlState::BusyClosing,);
}

#[test]
fn should_reject_new_operation_after_close_request() {
    let (_file, handle) = default_session();

    handle.request_close();

    let error = handle.acquire_operation().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
}

#[test]
fn should_reject_read_after_close_request() {
    let (_file, handle) = default_session();

    handle.request_close();

    let error = handle.next_chunk().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
}

// ============================================================
// Physical close
// ============================================================

#[test]
fn should_complete_close() {
    let (_file, handle) = default_session();

    handle.complete_close().unwrap();

    assert!(handle.is_closed());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);

    assert_eq!(handle.control_state(), NativeControlState::Closed,);
}

#[test]
fn should_allow_repeated_close() {
    let (_file, handle) = default_session();

    for _ in 0..10 {
        handle.close().unwrap();
    }

    assert!(handle.is_closed());
}

#[test]
fn should_complete_close_with_pending_operation_guard() {
    let (_file, handle) = default_session();

    let guard = handle.acquire_operation().unwrap();

    handle.complete_close().unwrap();

    assert_eq!(handle.control_state(), NativeControlState::ClosedBusy,);

    assert!(handle.is_closed());

    assert!(handle.is_busy());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);

    drop(guard);

    assert_eq!(handle.control_state(), NativeControlState::Closed,);

    assert!(!handle.is_busy());
}

#[test]
fn should_reject_read_after_completed_close() {
    let (_file, handle) = default_session();

    handle.close().unwrap();

    let error = handle.next_chunk().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
}

#[test]
fn should_reject_operation_after_completed_close() {
    let (_file, handle) = default_session();

    handle.close().unwrap();

    let error = handle.acquire_operation().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
}

// ============================================================
// Metadata preservation
// ============================================================

#[test]
fn should_preserve_headers_after_close() {
    let (_file, handle) = default_session();

    handle.close().unwrap();

    let _guard = handle.acquire_metadata_operation().unwrap();

    let headers = handle.headers().unwrap().unwrap();

    assert_eq!(headers.names(), &["id".to_owned(), "name".to_owned()],);
}

#[test]
fn should_preserve_statistics_after_close() {
    let options = CsvReaderOptions {
        chunk_size: 1,

        ..Default::default()
    };

    let (_file, handle) = create_session(options);

    handle.next_chunk().unwrap().unwrap();

    let before = handle.statistics().unwrap();

    handle.close().unwrap();

    let after = handle.statistics().unwrap();

    assert_eq!(before, after);

    assert_eq!(after.records_delivered, 1);
}

#[test]
fn should_allow_metadata_operation_after_close() {
    let (_file, handle) = default_session();

    handle.close().unwrap();

    let guard = handle.acquire_metadata_operation().unwrap();

    assert!(handle.is_busy());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);

    drop(guard);

    assert!(!handle.is_busy());

    assert!(handle.is_closed());
}

// ============================================================
// Terminal states
// ============================================================

#[test]
fn should_close_completed_session() {
    let (_file, handle) = default_session();

    while handle.next_chunk().unwrap().is_some() {}

    assert_eq!(handle.state().unwrap(), CsvSessionState::Completed,);

    handle.close().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

#[test]
fn should_close_cancelled_session() {
    let (_file, handle) = default_session();

    handle.complete_cancellation().unwrap();

    handle.close().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

#[test]
fn should_preserve_closed_state_after_cancellation() {
    let (_file, handle) = default_session();

    handle.close().unwrap();

    handle.complete_cancellation().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

// ============================================================
// Shared ownership and concurrency
// ============================================================

#[test]
fn should_share_closed_state_between_clones() {
    let (_file, handle) = default_session();

    let cloned = handle.clone();

    cloned.close().unwrap();

    assert!(handle.is_closed());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

#[test]
fn should_allow_concurrent_close_requests() {
    const THREAD_COUNT: usize = 8;

    let (_file, handle) = default_session();

    let barrier = Arc::new(Barrier::new(THREAD_COUNT));

    let mut workers = Vec::new();

    for _ in 0..THREAD_COUNT {
        let shared = handle.clone();

        let barrier = barrier.clone();

        workers.push(thread::spawn(move || {
            barrier.wait();

            shared.close().unwrap();
        }));
    }

    for worker in workers {
        worker.join().unwrap();
    }

    assert!(handle.is_closed());

    assert!(!handle.is_busy());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

#[test]
fn should_allow_concurrent_close_and_cancel() {
    let (_file, handle) = default_session();

    let barrier = Arc::new(Barrier::new(2));

    let closing = handle.clone();

    let close_barrier = barrier.clone();

    let worker = thread::spawn(move || {
        close_barrier.wait();

        closing.close().unwrap();
    });

    barrier.wait();

    handle.complete_cancellation().unwrap();

    worker.join().unwrap();

    assert!(handle.is_closed());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

#[test]
fn should_preserve_close_during_concurrent_guard_release() {
    let (_file, handle) = default_session();

    let guard = handle.acquire_operation().unwrap();

    let barrier = Arc::new(Barrier::new(2));

    let shared = handle.clone();

    let close_barrier = barrier.clone();

    let worker = thread::spawn(move || {
        close_barrier.wait();

        shared.close().unwrap();
    });

    barrier.wait();

    drop(guard);

    worker.join().unwrap();

    assert_eq!(handle.control_state(), NativeControlState::Closed,);

    assert!(!handle.is_busy());
}

#[test]
fn should_keep_independent_sessions_isolated() {
    let (_first_file, first) = default_session();

    let (_second_file, second) = default_session();

    first.close().unwrap();

    assert!(first.is_closed());

    assert!(!second.is_closed());

    assert_eq!(second.state().unwrap(), CsvSessionState::Active,);

    assert!(second.next_chunk().unwrap().is_some());
}

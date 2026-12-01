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

fn create_session(
    content: &str,
    options: CsvReaderOptions,
) -> (NamedTempFile, NativeSessionHandle) {
    let mut file = NamedTempFile::new().unwrap();

    file.write_all(content.as_bytes()).unwrap();

    file.flush().unwrap();

    let handle = NativeSessionHandle::open(file.path(), options).unwrap();

    (file, handle)
}

fn default_session() -> (NamedTempFile, NativeSessionHandle) {
    create_session(
        "id,name\n1,Alice\n2,Bob\n3,Charlie\n",
        CsvReaderOptions::default(),
    )
}

// ============================================================
// Controller integration
// ============================================================

#[test]
fn should_initialize_with_idle_control() {
    let (_file, handle) = default_session();

    assert_eq!(handle.control_state(), NativeControlState::Idle,);
}

#[test]
fn should_initialize_without_cancellation() {
    let (_file, handle) = default_session();

    assert!(!handle.is_cancellation_requested());
}

#[test]
fn should_report_busy_after_operation_acquisition() {
    let (_file, handle) = default_session();

    let _operation = handle.acquire_operation().unwrap();

    assert!(handle.is_busy());

    assert_eq!(handle.control_state(), NativeControlState::Busy,);
}

#[test]
fn should_release_control_after_operation_drop() {
    let (_file, handle) = default_session();

    let operation = handle.acquire_operation().unwrap();

    drop(operation);

    assert!(!handle.is_busy());

    assert_eq!(handle.control_state(), NativeControlState::Idle,);
}

#[test]
fn should_reject_concurrent_operation() {
    let (_file, handle) = default_session();

    let _operation = handle.acquire_operation().unwrap();

    let error = handle.acquire_operation().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionBusy,);
}

// ============================================================
// Cancellation requests
// ============================================================

#[test]
fn should_request_cancellation() {
    let (_file, handle) = default_session();

    handle.request_cancel();

    assert!(handle.is_cancellation_requested());
}

#[test]
fn should_allow_repeated_cancellation_requests() {
    let (_file, handle) = default_session();

    handle.request_cancel();
    handle.request_cancel();

    assert!(handle.is_cancellation_requested());
}

#[test]
fn should_request_cancellation_while_busy() {
    let (_file, handle) = default_session();

    let _operation = handle.acquire_operation().unwrap();

    handle.request_cancel();

    assert!(handle.is_cancellation_requested());

    assert!(handle.is_busy());
}

#[test]
fn should_cancel_idle_session() {
    let (_file, handle) = default_session();

    handle.cancel().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
}

#[test]
fn should_allow_repeated_cancel() {
    let (_file, handle) = default_session();

    handle.cancel().unwrap();
    handle.cancel().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
}

#[test]
fn should_reject_read_after_cancel() {
    let (_file, handle) = default_session();

    handle.cancel().unwrap();

    let error = handle.next_chunk().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvCancelled,);
}

#[test]
fn should_observe_pending_cancellation_before_read() {
    let (_file, handle) = default_session();

    handle.request_cancel();

    let error = handle.next_chunk().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvCancelled,);

    assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
}

#[test]
fn should_observe_pending_cancellation_on_state_query() {
    let (_file, handle) = default_session();

    handle.request_cancel();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
}

// ============================================================
// Statistics and metadata
// ============================================================

#[test]
fn should_not_deliver_records_after_cancel() {
    let (_file, handle) = default_session();

    handle.cancel().unwrap();

    assert!(handle.next_chunk().is_err());

    let statistics = handle.statistics().unwrap();

    assert_eq!(statistics.records_read, 0);

    assert_eq!(statistics.records_delivered, 0);

    assert_eq!(statistics.chunks_delivered, 0);
}

#[test]
fn should_preserve_delivered_statistics_after_cancel() {
    let options = CsvReaderOptions {
        chunk_size: 1,

        ..Default::default()
    };

    let (_file, handle) = create_session("id,name\n1,Alice\n2,Bob\n", options);

    let first = handle.next_chunk().unwrap().unwrap();

    assert_eq!(first.chunk_number, 1);

    handle.cancel().unwrap();

    let error = handle.next_chunk().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvCancelled,);

    let statistics = handle.statistics().unwrap();

    assert_eq!(statistics.records_read, 1);

    assert_eq!(statistics.records_delivered, 1);

    assert_eq!(statistics.valid_records, 1);

    assert_eq!(statistics.chunks_delivered, 1);

    assert_eq!(statistics.payload_bytes_delivered, 6);
}

#[test]
fn should_preserve_headers_after_cancel() {
    let (_file, handle) = default_session();

    handle.cancel().unwrap();

    let headers = handle.headers().unwrap().unwrap();

    assert_eq!(headers.names(), &["id".to_owned(), "name".to_owned()],);
}

// ============================================================
// Terminal states
// ============================================================

#[test]
fn should_preserve_completed_state_after_cancel() {
    let (_file, handle) = default_session();

    while handle.next_chunk().unwrap().is_some() {}

    handle.cancel().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Completed,);

    assert!(handle.next_chunk().unwrap().is_none());
}

#[test]
fn should_preserve_closed_state_after_cancel() {
    let (_file, handle) = default_session();

    handle.close().unwrap();

    handle.cancel().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

#[test]
fn should_allow_close_after_cancel() {
    let (_file, handle) = default_session();

    handle.cancel().unwrap();

    handle.close().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

// ============================================================
// Shared ownership
// ============================================================

#[test]
fn should_share_cancellation_between_clones() {
    let (_file, handle) = default_session();

    let cloned = handle.clone();

    cloned.request_cancel();

    assert!(handle.is_cancellation_requested());
}

#[test]
fn should_share_cancelled_state_between_clones() {
    let (_file, handle) = default_session();

    let cloned = handle.clone();

    cloned.cancel().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
}

#[test]
fn should_keep_independent_sessions_isolated() {
    let (_first_file, first) = default_session();

    let (_second_file, second) = default_session();

    first.cancel().unwrap();

    assert_eq!(first.state().unwrap(), CsvSessionState::Cancelled,);

    assert_eq!(second.state().unwrap(), CsvSessionState::Active,);

    assert!(!second.is_cancellation_requested());

    assert!(second.next_chunk().unwrap().is_some());
}

// ============================================================
// Cross-thread cancellation
// ============================================================

#[test]
fn should_request_cancellation_from_another_thread() {
    let (_file, handle) = default_session();

    let operation = handle.acquire_operation().unwrap();

    let shared = handle.clone();

    let worker = thread::spawn(move || {
        shared.request_cancel();
    });

    worker.join().unwrap();

    assert!(handle.is_cancellation_requested());

    assert!(handle.is_busy());

    drop(operation);

    assert!(!handle.is_busy());

    let error = handle.next_chunk().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvCancelled,);
}

#[test]
fn should_allow_concurrent_cancellation_requests() {
    const THREAD_COUNT: usize = 8;

    let (_file, handle) = default_session();

    let barrier = Arc::new(Barrier::new(THREAD_COUNT));

    let mut workers = Vec::new();

    for _ in 0..THREAD_COUNT {
        let shared = handle.clone();

        let barrier = barrier.clone();

        workers.push(thread::spawn(move || {
            barrier.wait();

            shared.cancel().unwrap();
        }));
    }

    for worker in workers {
        worker.join().unwrap();
    }

    assert!(handle.is_cancellation_requested());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);

    assert!(!handle.is_busy());
}

// ============================================================
// Cancellation completion
// ============================================================

#[test]
fn should_complete_cancellation_for_idle_session() {
    let (_file, handle) = default_session();

    handle.complete_cancellation().unwrap();

    assert!(handle.is_cancellation_requested());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
}

#[test]
fn should_complete_pending_cancellation() {
    let (_file, handle) = default_session();

    handle.request_cancel();

    handle.complete_cancellation().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
}

#[test]
fn should_complete_cancellation_while_guard_is_active() {
    let (_file, handle) = default_session();

    let operation = handle.acquire_operation().unwrap();

    handle.complete_cancellation().unwrap();

    assert!(handle.is_busy());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);

    drop(operation);

    assert!(!handle.is_busy());
}

#[test]
fn should_allow_repeated_cancellation_completion() {
    let (_file, handle) = default_session();

    for _ in 0..10 {
        handle.complete_cancellation().unwrap();
    }

    assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
}

#[test]
fn should_preserve_completed_session_on_cancellation_completion() {
    let (_file, handle) = default_session();

    while handle.next_chunk().unwrap().is_some() {}

    let before = handle.statistics().unwrap();

    handle.complete_cancellation().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Completed,);

    assert_eq!(handle.statistics().unwrap(), before,);
}

#[test]
fn should_preserve_closed_session_on_cancellation_completion() {
    let (_file, handle) = default_session();

    handle.close().unwrap();

    handle.complete_cancellation().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

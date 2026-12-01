use std::io::Write;
use std::sync::{Arc, Barrier};
use std::thread;

use tempfile::NamedTempFile;

use tyorm_batch_csv::{CsvErrorPolicy, CsvReaderOptions, CsvSessionState};

use tyorm_batch_csv::bindings::{
    NativeControlState, NativeCsvErrorCode, NativeSessionControl,
    session_handle::NativeSessionHandle,
};

use tyorm_batch_csv::CsvCancellationToken;

// ============================================================
// Configuration
// ============================================================

const RACE_ITERATIONS: usize = 64;

const THREAD_COUNT: usize = 8;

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

fn create_numbered_session(
    records: usize,
    chunk_size: usize,
) -> (NamedTempFile, NativeSessionHandle) {
    let mut content = String::from("id,name\n");

    for index in 1..=records {
        content.push_str(&format!("{index},User{index}\n"));
    }

    create_session(
        &content,
        CsvReaderOptions {
            chunk_size,
            ..Default::default()
        },
    )
}

// ============================================================
// Controller races
// ============================================================

#[test]
fn should_preserve_close_request_during_operation_acquisition() {
    for _ in 0..RACE_ITERATIONS {
        let control = NativeSessionControl::new(CsvCancellationToken::new());

        let barrier = Arc::new(Barrier::new(2));

        let shared = control.clone();

        let worker_barrier = barrier.clone();

        let worker = thread::spawn(move || {
            worker_barrier.wait();

            shared.request_close();
        });

        barrier.wait();

        let operation = control.acquire_operation();

        worker.join().unwrap();

        assert!(control.is_close_requested());

        match operation {
            Ok(guard) => {
                assert_eq!(control.state(), NativeControlState::BusyClosing,);

                drop(guard);
            }

            Err(error) => {
                assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
            }
        }

        assert_eq!(control.state(), NativeControlState::CloseRequested,);
    }
}

#[test]
fn should_preserve_close_during_operation_release() {
    for _ in 0..RACE_ITERATIONS {
        let control = NativeSessionControl::new(CsvCancellationToken::new());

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

        assert!(control.is_cancellation_requested(),);
    }
}

#[test]
fn should_reject_all_new_operations_after_close_request() {
    let control = NativeSessionControl::new(CsvCancellationToken::new());

    control.request_close();

    let barrier = Arc::new(Barrier::new(THREAD_COUNT));

    let mut workers = Vec::new();

    for _ in 0..THREAD_COUNT {
        let shared = control.clone();

        let barrier = barrier.clone();

        workers.push(thread::spawn(move || {
            barrier.wait();

            let error = shared.acquire_operation().unwrap_err();

            assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
        }));
    }

    for worker in workers {
        worker.join().unwrap();
    }

    assert_eq!(control.state(), NativeControlState::CloseRequested,);
}

// ============================================================
// Read versus cancellation
// ============================================================

#[test]
fn should_preserve_consistency_during_read_and_cancel() {
    for _ in 0..RACE_ITERATIONS {
        let (_file, handle) = create_numbered_session(100, 25);

        let operation = handle.acquire_operation().unwrap();

        let barrier = Arc::new(Barrier::new(2));

        let shared = handle.clone();

        let worker_barrier = barrier.clone();

        let worker = thread::spawn(move || {
            worker_barrier.wait();

            let result = shared.next_chunk();

            drop(operation);

            result
        });

        barrier.wait();

        handle.complete_cancellation().unwrap();

        let result = worker.join().unwrap();

        let delivered = match result {
            Ok(Some(chunk)) => {
                assert_eq!(chunk.chunk_number, 1);

                assert_eq!(chunk.records.len(), 25);

                chunk.records.len() as u64
            }

            Err(error) => {
                assert_eq!(error.code, NativeCsvErrorCode::CsvCancelled,);

                0
            }

            Ok(None) => {
                panic!("Unexpected end of CSV");
            }
        };

        let statistics = handle.statistics().unwrap();

        assert_eq!(statistics.records_delivered, delivered,);

        assert!(statistics.records_read >= statistics.records_delivered,);

        assert_eq!(
            statistics.undelivered_records(),
            statistics.records_read - statistics.records_delivered,
        );

        assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);

        assert!(!handle.is_busy());
    }
}

// ============================================================
// Read versus close
// ============================================================

#[test]
fn should_preserve_consistency_during_read_and_close() {
    for _ in 0..RACE_ITERATIONS {
        let (_file, handle) = create_numbered_session(100, 25);

        let operation = handle.acquire_operation().unwrap();

        let barrier = Arc::new(Barrier::new(2));

        let shared = handle.clone();

        let worker_barrier = barrier.clone();

        let worker = thread::spawn(move || {
            worker_barrier.wait();

            let result = shared.next_chunk();

            drop(operation);

            result
        });

        barrier.wait();

        handle.close().unwrap();

        let result = worker.join().unwrap();

        let delivered = match result {
            Ok(Some(chunk)) => {
                assert_eq!(chunk.chunk_number, 1);

                assert_eq!(chunk.records.len(), 25);

                chunk.records.len() as u64
            }

            Err(error) => {
                assert!(matches!(
                    error.code,
                    NativeCsvErrorCode::CsvCancelled | NativeCsvErrorCode::CsvSessionClosed
                ));

                0
            }

            Ok(None) => {
                panic!("Unexpected end of CSV");
            }
        };

        assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);

        assert_eq!(handle.statistics().unwrap().records_delivered, delivered,);

        assert!(handle.is_closed());

        assert!(!handle.is_busy());

        let error = handle.next_chunk().unwrap_err();

        assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
    }
}

// ============================================================
// Guard release versus physical close
// ============================================================

#[test]
fn should_preserve_closed_state_during_guard_release() {
    for _ in 0..RACE_ITERATIONS {
        let (_file, handle) = create_numbered_session(10, 5);

        let guard = handle.acquire_operation().unwrap();

        let barrier = Arc::new(Barrier::new(2));

        let shared = handle.clone();

        let worker_barrier = barrier.clone();

        let worker = thread::spawn(move || {
            worker_barrier.wait();

            shared.complete_close().unwrap();
        });

        barrier.wait();

        drop(guard);

        worker.join().unwrap();

        assert_eq!(handle.control_state(), NativeControlState::Closed,);

        assert!(!handle.is_busy());
    }
}

// ============================================================
// Concurrent lifecycle operations
// ============================================================

#[test]
fn should_preserve_closed_state_with_concurrent_cancel_and_close() {
    let (_file, handle) = create_numbered_session(100, 10);

    let barrier = Arc::new(Barrier::new(THREAD_COUNT));

    let mut workers = Vec::new();

    for index in 0..THREAD_COUNT {
        let shared = handle.clone();

        let barrier = barrier.clone();

        workers.push(thread::spawn(move || {
            barrier.wait();

            if index % 2 == 0 {
                shared.complete_close().unwrap();
            } else {
                shared.complete_cancellation().unwrap();
            }
        }));
    }

    for worker in workers {
        worker.join().unwrap();
    }

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);

    assert!(handle.is_closed());

    assert!(!handle.is_busy());
}

#[test]
fn should_preserve_statistics_during_concurrent_close_requests() {
    let (_file, handle) = create_numbered_session(100, 10);

    for _ in 0..3 {
        handle.next_chunk().unwrap().unwrap();
    }

    let before = handle.statistics().unwrap();

    let barrier = Arc::new(Barrier::new(THREAD_COUNT));

    let mut workers = Vec::new();

    for _ in 0..THREAD_COUNT {
        let shared = handle.clone();

        let barrier = barrier.clone();

        workers.push(thread::spawn(move || {
            barrier.wait();

            shared.complete_close().unwrap();
        }));
    }

    for worker in workers {
        worker.join().unwrap();
    }

    let after = handle.statistics().unwrap();

    assert_eq!(before, after);

    assert_eq!(after.records_delivered, 30);

    assert_eq!(after.chunks_delivered, 3);
}

// ============================================================
// Record integrity
// ============================================================

#[test]
fn should_not_duplicate_or_lose_records_between_threads() {
    const RECORD_COUNT: usize = 1_000;

    let (_file, handle) = create_numbered_session(RECORD_COUNT, 25);

    let barrier = Arc::new(Barrier::new(THREAD_COUNT));

    let mut workers = Vec::new();

    for _ in 0..THREAD_COUNT {
        let shared = handle.clone();

        let barrier = barrier.clone();

        workers.push(thread::spawn(move || {
            let mut chunks = Vec::new();

            barrier.wait();

            loop {
                let guard = match shared.acquire_operation() {
                    Ok(guard) => guard,

                    Err(error) => {
                        assert_eq!(error.code, NativeCsvErrorCode::CsvSessionBusy,);

                        thread::yield_now();

                        continue;
                    }
                };

                let result = shared.next_chunk().unwrap();

                drop(guard);

                match result {
                    Some(chunk) => chunks.push(chunk),

                    None => break,
                }
            }

            chunks
        }));
    }

    let mut chunks: Vec<_> = workers
        .into_iter()
        .flat_map(|worker| worker.join().unwrap())
        .collect();

    chunks.sort_by_key(|chunk| chunk.chunk_number);

    assert_eq!(chunks.len(), 40);

    let mut expected_record = 1_u64;

    for (index, chunk) in chunks.iter().enumerate() {
        assert_eq!(chunk.chunk_number, index as u64 + 1,);

        for record in &chunk.records {
            assert_eq!(record.position.record_number, expected_record,);

            assert_eq!(record.values[0], expected_record.to_string(),);

            expected_record += 1;
        }
    }

    assert_eq!(expected_record, RECORD_COUNT as u64 + 1,);

    let statistics = handle.statistics().unwrap();

    assert_eq!(statistics.records_read, RECORD_COUNT as u64,);

    assert_eq!(statistics.records_delivered, RECORD_COUNT as u64,);

    assert_eq!(statistics.undelivered_records(), 0);

    assert_eq!(handle.state().unwrap(), CsvSessionState::Completed,);
}

// ============================================================
// Error preservation
// ============================================================

#[test]
fn should_preserve_original_error_after_cancellation() {
    let (_file, handle) = create_session(
        "id,name\n1,Alice\n2\n",
        CsvReaderOptions {
            error_policy: CsvErrorPolicy::FailFast,
            ..Default::default()
        },
    );

    let guard = handle.acquire_operation().unwrap();

    let error = handle.next_chunk().unwrap_err();

    handle.complete_cancellation().unwrap();

    assert_eq!(error.code, NativeCsvErrorCode::CsvRecordRejected,);

    assert_eq!(handle.state().unwrap(), CsvSessionState::Failed,);

    drop(guard);

    assert!(!handle.is_busy());
}

#[test]
fn should_release_operation_guard_after_failed_read() {
    let (_file, handle) = create_session(
        "id,name\n1,Alice\n2\n",
        CsvReaderOptions {
            error_policy: CsvErrorPolicy::FailFast,
            ..Default::default()
        },
    );

    {
        let _guard = handle.acquire_operation().unwrap();

        let error = handle.next_chunk().unwrap_err();

        assert_eq!(error.code, NativeCsvErrorCode::CsvRecordRejected,);
    }

    assert!(!handle.is_busy());

    let _metadata = handle.acquire_metadata_operation().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Failed,);
}

// ============================================================
// Session isolation
// ============================================================

#[test]
fn should_process_independent_sessions_concurrently() {
    const SESSION_COUNT: usize = 8;

    let mut fixtures = Vec::new();

    let mut workers = Vec::new();

    let barrier = Arc::new(Barrier::new(SESSION_COUNT));

    for index in 0..SESSION_COUNT {
        let (file, handle) = create_numbered_session(100, 10);

        fixtures.push(file);

        let barrier = barrier.clone();

        workers.push(thread::spawn(move || {
            barrier.wait();

            if index % 2 == 0 {
                handle.close().unwrap();

                assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);

                assert_eq!(handle.statistics().unwrap().records_delivered, 0,);
            } else {
                while handle.next_chunk().unwrap().is_some() {}

                assert_eq!(handle.state().unwrap(), CsvSessionState::Completed,);

                assert_eq!(handle.statistics().unwrap().records_delivered, 100,);
            }
        }));
    }

    for worker in workers {
        worker.join().unwrap();
    }

    drop(fixtures);
}

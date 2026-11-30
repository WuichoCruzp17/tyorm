use std::io::{BufWriter, Write};
use std::sync::{Arc, Barrier};
use std::thread;

use tempfile::NamedTempFile;

use tyorm_batch_csv::{CsvReaderOptions, CsvSessionState};

use tyorm_batch_csv::bindings::{NativeCsvErrorCode, session_handle::NativeSessionHandle};

// ============================================================
// Configuration
// ============================================================

const RECORD_COUNT: usize = 100_000;

const CHUNK_SIZE: usize = 1_000;

// ============================================================
// Fixtures
// ============================================================

fn create_fixture(records: usize, invalid_every: Option<usize>) -> NamedTempFile {
    let mut file = NamedTempFile::new().unwrap();

    {
        let mut writer = BufWriter::new(file.as_file_mut());

        writeln!(writer, "id,code,name,email,status,amount").unwrap();

        for index in 1..=records {
            if invalid_every.is_some_and(|interval| index % interval == 0) {
                writeln!(writer, "{index},INVALID").unwrap();

                continue;
            }

            writeln!(
                writer,
                "{index},USER-{index},Customer {index},\
                 customer{index}@example.com,ACTIVE,100.00"
            )
            .unwrap();
        }

        writer.flush().unwrap();
    }

    file
}

fn open_session(file: &NamedTempFile, chunk_size: usize) -> NativeSessionHandle {
    NativeSessionHandle::open(
        file.path(),
        CsvReaderOptions {
            chunk_size,
            ..Default::default()
        },
    )
    .unwrap()
}

fn consume_session(handle: &NativeSessionHandle) -> u64 {
    let mut delivered = 0_u64;

    let mut expected_chunk = 1_u64;

    while let Some(chunk) = handle.next_chunk().unwrap() {
        assert_eq!(chunk.chunk_number, expected_chunk,);

        expected_chunk += 1;

        for record in &chunk.records {
            delivered += 1;

            assert_eq!(record.position.record_number, delivered,);

            assert_eq!(record.values[0], delivered.to_string(),);
        }
    }

    delivered
}

// ============================================================
// Large files
// ============================================================

#[test]
fn should_process_one_hundred_thousand_records() {
    let file = create_fixture(RECORD_COUNT, None);

    let handle = open_session(&file, CHUNK_SIZE);

    let delivered = consume_session(&handle);

    assert_eq!(delivered, RECORD_COUNT as u64,);

    let statistics = handle.statistics().unwrap();

    assert_eq!(statistics.records_delivered, RECORD_COUNT as u64,);

    assert_eq!(statistics.valid_records, RECORD_COUNT as u64,);

    assert_eq!(statistics.invalid_records, 0);

    assert_eq!(statistics.chunks_delivered, 100);

    assert_eq!(statistics.undelivered_records(), 0);

    assert_eq!(handle.state().unwrap(), CsvSessionState::Completed,);

    handle.close().unwrap();
}

#[test]
#[ignore = "Heavy stress test"]
fn should_process_one_million_records() {
    const TOTAL: usize = 1_000_000;

    let file = create_fixture(TOTAL, None);

    let handle = open_session(&file, 5_000);

    assert_eq!(consume_session(&handle), TOTAL as u64,);

    let statistics = handle.statistics().unwrap();

    assert_eq!(statistics.records_delivered, TOTAL as u64,);

    assert_eq!(statistics.chunks_delivered, 200);

    assert_eq!(statistics.undelivered_records(), 0);

    handle.close().unwrap();
}

// ============================================================
// Invalid records under load
// ============================================================

#[test]
fn should_preserve_anomaly_statistics_under_load() {
    let file = create_fixture(RECORD_COUNT, Some(100));

    let handle = open_session(&file, CHUNK_SIZE);

    assert_eq!(consume_session(&handle), RECORD_COUNT as u64,);

    let statistics = handle.statistics().unwrap();

    assert_eq!(statistics.valid_records, 99_000,);

    assert_eq!(statistics.invalid_records, 1_000,);

    assert_eq!(
        statistics.records_delivered,
        statistics.valid_records + statistics.invalid_records,
    );

    assert!(statistics.error_count >= 1_000);

    assert_eq!(statistics.fatal_count, 0);

    handle.close().unwrap();
}

// ============================================================
// Independent concurrent sessions
// ============================================================

#[test]
fn should_process_eight_sessions_concurrently() {
    const SESSION_COUNT: usize = 8;

    const RECORDS: usize = 25_000;

    let file = create_fixture(RECORDS, None);

    let barrier = Arc::new(Barrier::new(SESSION_COUNT));

    let mut workers = Vec::new();

    for _ in 0..SESSION_COUNT {
        let handle = open_session(&file, CHUNK_SIZE);

        let barrier = barrier.clone();

        workers.push(thread::spawn(move || {
            barrier.wait();

            let delivered = consume_session(&handle);

            assert_eq!(delivered, RECORDS as u64,);

            assert_eq!(handle.state().unwrap(), CsvSessionState::Completed,);

            handle.close().unwrap();

            delivered
        }));
    }

    let total: u64 = workers
        .into_iter()
        .map(|worker| worker.join().unwrap())
        .sum();

    assert_eq!(total, (SESSION_COUNT * RECORDS) as u64,);
}

// ============================================================
// Repeated lifecycle operations
// ============================================================

#[test]
fn should_open_and_close_one_thousand_sessions() {
    let file = create_fixture(100, None);

    for _ in 0..1_000 {
        let handle = open_session(&file, 10);

        handle.next_chunk().unwrap().unwrap();

        handle.close().unwrap();

        assert!(handle.is_closed());

        assert!(!handle.is_busy());

        assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
    }
}

#[test]
fn should_cancel_one_hundred_sessions() {
    let file = create_fixture(1_000, None);

    for _ in 0..100 {
        let handle = open_session(&file, 100);

        handle.next_chunk().unwrap().unwrap();

        handle.complete_cancellation().unwrap();

        assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);

        let error = handle.next_chunk().unwrap_err();

        assert_eq!(error.code, NativeCsvErrorCode::CsvCancelled,);

        assert_eq!(handle.statistics().unwrap().records_delivered, 100,);

        handle.close().unwrap();
    }
}

// ============================================================
// Chunk size consistency
// ============================================================

#[test]
fn should_preserve_integrity_with_different_chunk_sizes() {
    let file = create_fixture(25_000, None);

    for chunk_size in [100, 1_000, 5_000, 10_000] {
        let handle = open_session(&file, chunk_size);

        assert_eq!(consume_session(&handle), 25_000,);

        let statistics = handle.statistics().unwrap();

        assert_eq!(statistics.records_delivered, 25_000,);

        assert_eq!(statistics.undelivered_records(), 0,);

        assert_eq!(
            statistics.chunks_delivered,
            25_000_usize.div_ceil(chunk_size) as u64,
        );

        handle.close().unwrap();
    }
}

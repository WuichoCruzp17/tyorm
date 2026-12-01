use std::io::Write;

use tempfile::NamedTempFile;

use tyorm_batch_csv::{CsvErrorPolicy, CsvReaderOptions, CsvSessionState, CsvTrim};

use tyorm_batch_csv::bindings::{NativeCsvErrorCode, session_handle::NativeSessionHandle};

// ============================================================
// Fixtures
// ============================================================

fn create_fixture(content: &str) -> NamedTempFile {
    let mut file = NamedTempFile::new().unwrap();

    file.write_all(content.as_bytes()).unwrap();

    file.flush().unwrap();

    file
}

fn create_session(
    content: &str,
    options: CsvReaderOptions,
) -> (NamedTempFile, NativeSessionHandle) {
    let file = create_fixture(content);

    let handle = NativeSessionHandle::open(file.path(), options).unwrap();

    (file, handle)
}

// ============================================================
// Session initialization
// ============================================================

#[test]
fn should_open_session() {
    let (_file, handle) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Active,);
}

#[test]
fn should_reject_missing_file() {
    let directory = tempfile::tempdir().unwrap();

    let path = directory.path().join("missing.csv");

    let result = NativeSessionHandle::open(path, CsvReaderOptions::default());

    let error = match result {
        Err(error) => error,
        Ok(_) => panic!("Expected I/O error"),
    };

    assert_eq!(error.code, NativeCsvErrorCode::CsvIoError,);
}

#[test]
fn should_reject_invalid_options() {
    let file = create_fixture("id,name\n1,Alice\n");

    let options = CsvReaderOptions {
        chunk_size: 0,
        ..Default::default()
    };

    let result = NativeSessionHandle::open(file.path(), options);

    let error = match result {
        Err(error) => error,
        Ok(_) => panic!("Expected invalid options"),
    };

    assert_eq!(error.code, NativeCsvErrorCode::CsvInvalidOption,);

    assert_eq!(error.details.field.as_deref(), Some("chunk_size"),);
}

// ============================================================
// Chunk processing
// ============================================================

#[test]
fn should_read_chunk() {
    let (_file, handle) = create_session("id,name\n1,Alice\n2,Bob\n", CsvReaderOptions::default());

    let chunk = handle.next_chunk().unwrap().unwrap();

    assert_eq!(chunk.chunk_number, 1);
    assert_eq!(chunk.len(), 2);
    assert_eq!(chunk.valid_count(), 2);
    assert_eq!(chunk.invalid_count(), 0);

    assert_eq!(
        chunk.records[0].values,
        vec!["1".to_owned(), "Alice".to_owned()],
    );
}

#[test]
fn should_read_multiple_chunks() {
    let options = CsvReaderOptions {
        chunk_size: 1,
        ..Default::default()
    };

    let (_file, handle) = create_session("id,name\n1,Alice\n2,Bob\n", options);

    let first = handle.next_chunk().unwrap().unwrap();

    let second = handle.next_chunk().unwrap().unwrap();

    assert_eq!(first.chunk_number, 1);
    assert_eq!(second.chunk_number, 2);

    assert_eq!(first.len(), 1);
    assert_eq!(second.len(), 1);

    assert!(handle.next_chunk().unwrap().is_none());
}

#[test]
fn should_complete_session_at_eof() {
    let (_file, handle) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    while handle.next_chunk().unwrap().is_some() {}

    assert_eq!(handle.state().unwrap(), CsvSessionState::Completed,);
}

#[test]
fn should_return_none_after_completion() {
    let (_file, handle) = create_session("id,name\n", CsvReaderOptions::default());

    assert!(handle.next_chunk().unwrap().is_none());

    assert!(handle.next_chunk().unwrap().is_none());

    assert_eq!(handle.state().unwrap(), CsvSessionState::Completed,);
}

#[test]
fn should_preserve_record_order() {
    let options = CsvReaderOptions {
        chunk_size: 2,
        ..Default::default()
    };

    let (_file, handle) = create_session(
        "id,name\n1,Alice\n2,Bob\n3,Charlie\n4,David\n5,Eva\n",
        options,
    );

    let mut values = Vec::new();

    while let Some(chunk) = handle.next_chunk().unwrap() {
        for record in chunk.records {
            values.push(record.values[0].clone());
        }
    }

    assert_eq!(values, vec!["1", "2", "3", "4", "5"],);
}

// ============================================================
// Headers
// ============================================================

#[test]
fn should_return_headers() {
    let (_file, handle) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    let headers = handle.headers().unwrap().unwrap();

    assert_eq!(headers.names(), &["id".to_owned(), "name".to_owned()],);

    assert_eq!(headers.len(), 2);
}

#[test]
fn should_return_none_without_headers() {
    let options = CsvReaderOptions {
        has_headers: false,
        ..Default::default()
    };

    let (_file, handle) = create_session("1,Alice\n", options);

    assert!(handle.headers().unwrap().is_none());
}

#[test]
fn should_preserve_normalized_header_metadata() {
    let options = CsvReaderOptions {
        trim: CsvTrim::Headers,
        ..Default::default()
    };

    let (_file, handle) = create_session(" id , name \n1,Alice\n", options);

    let headers = handle.headers().unwrap().unwrap();

    assert_eq!(headers.names(), &["id".to_owned(), "name".to_owned()],);

    assert_eq!(
        headers.original_names(),
        &[" id ".to_owned(), " name ".to_owned()],
    );

    assert!(headers.was_normalized());

    assert_eq!(headers.normalized_count(), 2);
}

// ============================================================
// Statistics
// ============================================================

#[test]
fn should_return_initial_statistics() {
    let (_file, handle) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    let statistics = handle.statistics().unwrap();

    assert_eq!(statistics.records_read, 0);
    assert_eq!(statistics.records_delivered, 0);
    assert_eq!(statistics.valid_records, 0);
    assert_eq!(statistics.invalid_records, 0);
    assert_eq!(statistics.chunks_delivered, 0);
    assert_eq!(statistics.payload_bytes_delivered, 0);
}

#[test]
fn should_update_statistics_after_reading() {
    let (_file, handle) = create_session("id,name\n1,Alice\n2,Bob\n", CsvReaderOptions::default());

    handle.next_chunk().unwrap();

    let statistics = handle.statistics().unwrap();

    assert_eq!(statistics.records_read, 2);
    assert_eq!(statistics.records_delivered, 2);
    assert_eq!(statistics.valid_records, 2);
    assert_eq!(statistics.invalid_records, 0);
    assert_eq!(statistics.chunks_delivered, 1);
    assert_eq!(statistics.payload_bytes_delivered, 10);
}

// ============================================================
// Session lifecycle
// ============================================================

#[test]
fn should_close_session() {
    let (_file, handle) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    handle.close().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

#[test]
fn should_allow_repeated_close() {
    let (_file, handle) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    handle.close().unwrap();

    handle.close().unwrap();

    assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
}

#[test]
fn should_reject_read_after_close() {
    let (_file, handle) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    handle.close().unwrap();

    let error = handle.next_chunk().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionClosed,);
}

#[test]
fn should_preserve_statistics_after_close() {
    let (_file, handle) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    handle.next_chunk().unwrap();

    handle.close().unwrap();

    let statistics = handle.statistics().unwrap();

    assert_eq!(statistics.records_delivered, 1);
    assert_eq!(statistics.chunks_delivered, 1);
}

// ============================================================
// Shared session ownership
// ============================================================

#[test]
fn should_share_session_between_clones() {
    let options = CsvReaderOptions {
        chunk_size: 1,
        ..Default::default()
    };

    let (_file, handle) = create_session("id,name\n1,Alice\n2,Bob\n", options);

    let cloned = handle.clone();

    let first = handle.next_chunk().unwrap().unwrap();

    let second = cloned.next_chunk().unwrap().unwrap();

    assert_eq!(first.chunk_number, 1);
    assert_eq!(second.chunk_number, 2);

    assert_eq!(cloned.statistics().unwrap().records_delivered, 2,);
}

#[test]
fn should_share_operation_state_between_clones() {
    let (_file, handle) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    let cloned = handle.clone();

    let _operation = handle.acquire_operation().unwrap();

    let error = cloned.acquire_operation().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionBusy,);
}

#[test]
fn should_allow_operation_after_guard_release() {
    let (_file, handle) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    let operation = handle.acquire_operation().unwrap();

    drop(operation);

    assert!(handle.acquire_operation().is_ok());
}

#[test]
fn should_allow_independent_sessions() {
    let (_first_file, first) = create_session("id,name\n1,Alice\n", CsvReaderOptions::default());

    let (_second_file, second) = create_session("id,name\n2,Bob\n", CsvReaderOptions::default());

    let _first_operation = first.acquire_operation().unwrap();

    let _second_operation = second.acquire_operation().unwrap();

    let first_chunk = first.next_chunk().unwrap().unwrap();

    let second_chunk = second.next_chunk().unwrap().unwrap();

    assert_eq!(first_chunk.records[0].values[0], "1");

    assert_eq!(second_chunk.records[0].values[0], "2");
}

// ============================================================
// Error propagation
// ============================================================

#[test]
fn should_propagate_record_rejection() {
    let options = CsvReaderOptions {
        error_policy: CsvErrorPolicy::FailFast,
        ..Default::default()
    };

    let (_file, handle) = create_session("id,name\n1,Alice\n2\n", options);

    let error = handle.next_chunk().unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvRecordRejected,);

    assert_eq!(handle.state().unwrap(), CsvSessionState::Failed,);

    assert_eq!(error.position.unwrap().record_number, "2",);

    let statistics = handle.statistics().unwrap();

    assert_eq!(statistics.records_read, 2);
    assert_eq!(statistics.records_delivered, 0);
    assert_eq!(statistics.undelivered_records(), 2);
}

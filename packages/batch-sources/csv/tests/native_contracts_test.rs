use tyorm_batch_csv::bindings::*;
use tyorm_batch_csv::*;

fn position(number: u64) -> CsvPosition {
    CsvPosition {
        record_number: number,
        line_start: number + 1,
        line_end: number + 1,
        byte_offset: 0,
    }
}

fn record(number: u64, values: &[&str]) -> RawBatchRecord {
    RawBatchRecord {
        position: position(number),

        values: values.iter().map(|value| value.to_string()).collect(),

        anomalies: Vec::new(),
    }
}

fn assert_invalid_option(options: NativeCsvReaderOptions, expected_field: &str) {
    match options.into_core() {
        Err(CsvError::InvalidOption { field, .. }) => {
            assert_eq!(field, expected_field);
        }

        result => {
            panic!("Expected invalid option, got {result:?}");
        }
    }
}

#[test]
fn should_convert_default_native_options() {
    let native = NativeCsvReaderOptions::default();

    let options = native.into_core().unwrap();

    assert_eq!(options, CsvReaderOptions::default());
}

#[test]
fn should_convert_custom_native_options() {
    let native = NativeCsvReaderOptions {
        delimiter: Some(";".to_owned()),
        quote: Some("'".to_owned()),
        escape: Some("\\".to_owned()),

        double_quote: Some(false),
        has_headers: Some(false),

        encoding: Some("Windows1252".to_owned()),
        trim: Some("All".to_owned()),
        error_policy: Some("FailFast".to_owned()),

        chunk_size: Some(500),
        max_columns: Some(50),

        max_field_bytes: Some(1024),
        max_record_bytes: Some(4096),
        max_chunk_bytes: Some(8192),
    };

    let options = native.into_core().unwrap();

    assert_eq!(options.delimiter, b';');
    assert_eq!(options.quote, b'\'');
    assert_eq!(options.escape, Some(b'\\'));

    assert!(!options.double_quote);
    assert!(!options.has_headers);

    assert_eq!(options.encoding, CsvEncoding::Windows1252);
    assert_eq!(options.trim, CsvTrim::All);
    assert_eq!(options.error_policy, CsvErrorPolicy::FailFast);

    assert_eq!(options.chunk_size, 500);
    assert_eq!(options.max_columns, 50);

    assert_eq!(options.max_field_bytes, 1024);
    assert_eq!(options.max_record_bytes, 4096);
    assert_eq!(options.max_chunk_bytes, 8192);
}

#[test]
fn should_support_try_from_conversion() {
    let native = NativeCsvReaderOptions::default();

    let options = CsvReaderOptions::try_from(native).unwrap();

    assert_eq!(options, CsvReaderOptions::default());
}

#[test]
fn should_convert_tab_delimiter() {
    let native = NativeCsvReaderOptions {
        delimiter: Some("\t".to_owned()),
        ..Default::default()
    };

    let options = native.into_core().unwrap();

    assert_eq!(options.delimiter, b'\t');
}

#[test]
fn should_reject_empty_delimiter() {
    assert_invalid_option(
        NativeCsvReaderOptions {
            delimiter: Some(String::new()),
            ..Default::default()
        },
        "delimiter",
    );
}

#[test]
fn should_reject_multiple_delimiter_characters() {
    assert_invalid_option(
        NativeCsvReaderOptions {
            delimiter: Some(";;".to_owned()),
            ..Default::default()
        },
        "delimiter",
    );
}

#[test]
fn should_reject_non_ascii_delimiter() {
    assert_invalid_option(
        NativeCsvReaderOptions {
            delimiter: Some("é".to_owned()),
            ..Default::default()
        },
        "delimiter",
    );
}

#[test]
fn should_reject_invalid_encoding() {
    assert_invalid_option(
        NativeCsvReaderOptions {
            encoding: Some("Unknown".to_owned()),
            ..Default::default()
        },
        "encoding",
    );
}

#[test]
fn should_reject_invalid_trim() {
    assert_invalid_option(
        NativeCsvReaderOptions {
            trim: Some("Unknown".to_owned()),
            ..Default::default()
        },
        "trim",
    );
}

#[test]
fn should_reject_invalid_error_policy() {
    assert_invalid_option(
        NativeCsvReaderOptions {
            error_policy: Some("Unknown".to_owned()),
            ..Default::default()
        },
        "error_policy",
    );
}

#[test]
fn should_reuse_core_options_validation() {
    assert_invalid_option(
        NativeCsvReaderOptions {
            chunk_size: Some(0),
            ..Default::default()
        },
        "chunk_size",
    );
}

#[test]
fn should_reject_conflicting_delimiter_and_quote() {
    assert_invalid_option(
        NativeCsvReaderOptions {
            delimiter: Some(",".to_owned()),
            quote: Some(",".to_owned()),
            ..Default::default()
        },
        "delimiter",
    );
}

#[test]
fn should_convert_native_position() {
    let native = NativeCsvPosition::from(CsvPosition {
        record_number: 100,
        line_start: 101,
        line_end: 103,
        byte_offset: 2048,
    });

    assert_eq!(native.record_number, "100");
    assert_eq!(native.line_start, "101");
    assert_eq!(native.line_end, "103");
    assert_eq!(native.byte_offset, "2048");
}

#[test]
fn should_preserve_u64_precision() {
    let native = NativeCsvPosition::from(CsvPosition {
        record_number: u64::MAX,
        line_start: u64::MAX,
        line_end: u64::MAX,
        byte_offset: u64::MAX,
    });

    assert_eq!(native.record_number, "18446744073709551615",);

    assert_eq!(native.byte_offset, u64::MAX.to_string(),);
}

#[test]
fn should_convert_warning_anomaly() {
    let native = NativeCsvAnomaly::from(CsvAnomaly {
        code: CsvAnomalyCode::SuspiciousCharacter,
        severity: AnomalySeverity::Warning,
        column_index: Some(1),
        message: "Suspicious character".to_owned(),
    });

    assert_eq!(native.code, "SuspiciousCharacter");
    assert_eq!(native.severity, "Warning");
    assert_eq!(native.column_index.as_deref(), Some("1"));
    assert_eq!(native.message, "Suspicious character");
}

#[test]
fn should_convert_error_anomaly() {
    let native = NativeCsvAnomaly::from(CsvAnomaly {
        code: CsvAnomalyCode::MissingColumn,
        severity: AnomalySeverity::Error,
        column_index: Some(2),
        message: "Missing column".to_owned(),
    });

    assert_eq!(native.code, "MissingColumn");
    assert_eq!(native.severity, "Error");
    assert_eq!(native.column_index.as_deref(), Some("2"));
}

#[test]
fn should_convert_fatal_anomaly_without_column() {
    let native = NativeCsvAnomaly::from(CsvAnomaly {
        code: CsvAnomalyCode::InvalidEncoding,
        severity: AnomalySeverity::Fatal,
        column_index: None,
        message: "Invalid encoding".to_owned(),
    });

    assert_eq!(native.code, "InvalidEncoding");
    assert_eq!(native.severity, "Fatal");
    assert!(native.column_index.is_none());
}

#[test]
fn should_convert_valid_record() {
    let native = NativeCsvRecord::from(record(1, &["0001", "José", "12.500"]));

    assert!(native.valid);
    assert!(!native.has_anomalies);
    assert!(native.anomalies.is_empty());

    assert_eq!(native.values, vec!["0001", "José", "12.500"],);

    assert_eq!(native.position.record_number, "1");
}

#[test]
fn should_convert_invalid_record() {
    let mut source = record(1, &["0001"]);

    source.anomalies.push(CsvAnomaly {
        code: CsvAnomalyCode::MissingColumn,
        severity: AnomalySeverity::Error,
        column_index: Some(1),
        message: "Missing column".to_owned(),
    });

    let native = NativeCsvRecord::from(source);

    assert!(!native.valid);
    assert!(native.has_anomalies);
    assert_eq!(native.anomalies.len(), 1);
}

#[test]
fn should_preserve_valid_record_with_warnings() {
    let mut source = record(1, &["José\u{200B}"]);

    source.anomalies.push(CsvAnomaly {
        code: CsvAnomalyCode::SuspiciousCharacter,
        severity: AnomalySeverity::Warning,
        column_index: Some(0),
        message: "Suspicious character".to_owned(),
    });

    let native = NativeCsvRecord::from(source);

    assert!(native.valid);
    assert!(native.has_anomalies);
    assert_eq!(native.anomalies.len(), 1);
}

#[test]
fn should_preserve_unicode_and_empty_values() {
    let native = NativeCsvRecord::from(record(1, &["", "東京", "😀"]));

    assert_eq!(native.values, vec!["", "東京", "😀"]);
}

#[test]
fn should_convert_native_chunk() {
    let source = CsvChunk {
        chunk_number: 1,

        records: vec![record(1, &["Luis"]), record(2, &["Ana"])],

        payload_bytes: 7,
    };

    let native = NativeCsvChunk::from(source);

    assert_eq!(native.chunk_number, "1");
    assert_eq!(native.payload_bytes, "7");

    assert_eq!(native.record_count, "2");
    assert_eq!(native.valid_count, "2");
    assert_eq!(native.invalid_count, "0");

    assert_eq!(native.records.len(), 2);
}

#[test]
fn should_preserve_chunk_record_order() {
    let source = CsvChunk {
        chunk_number: 10,

        records: vec![
            record(20, &["Luis"]),
            record(21, &["Ana"]),
            record(22, &["Pedro"]),
        ],

        payload_bytes: 12,
    };

    let native = NativeCsvChunk::from(source);

    let numbers: Vec<&str> = native
        .records
        .iter()
        .map(|record| record.position.record_number.as_str())
        .collect();

    assert_eq!(numbers, vec!["20", "21", "22"]);
}

#[test]
fn should_preserve_invalid_chunk_counts() {
    let mut invalid = record(2, &["2"]);

    invalid.anomalies.push(CsvAnomaly {
        code: CsvAnomalyCode::MissingColumn,
        severity: AnomalySeverity::Error,
        column_index: Some(1),
        message: "Missing column".to_owned(),
    });

    let source = CsvChunk {
        chunk_number: 1,

        records: vec![record(1, &["1", "Luis"]), invalid],

        payload_bytes: 6,
    };

    let native = NativeCsvChunk::from(source);

    assert_eq!(native.record_count, "2");
    assert_eq!(native.valid_count, "1");
    assert_eq!(native.invalid_count, "1");
}

#[test]
fn should_convert_native_headers() {
    let reader =
        CsvReader::new("id,name\n1,Luis\n".as_bytes(), CsvReaderOptions::default()).unwrap();

    let native = NativeCsvHeaders::from(reader.header_metadata().unwrap());

    assert_eq!(native.names, vec!["id", "name"]);
    assert_eq!(native.original_names, vec!["id", "name"]);

    assert_eq!(native.count, "2");
    assert_eq!(native.normalized_count, "0");

    assert!(!native.was_normalized);
}

#[test]
fn should_preserve_original_normalized_headers() {
    let options = CsvReaderOptions {
        trim: CsvTrim::All,
        ..Default::default()
    };

    let reader = CsvReader::new(" id , name \n1,Luis\n".as_bytes(), options).unwrap();

    let native = NativeCsvHeaders::from(reader.header_metadata().unwrap());

    assert_eq!(native.names, vec!["id", "name"]);

    assert_eq!(native.original_names, vec![" id ", " name "],);

    assert!(native.was_normalized);
    assert_eq!(native.normalized_count, "2");
}

#[test]
fn should_convert_default_statistics() {
    let source = CsvSessionStatistics::default();

    let native = NativeCsvSessionStatistics::from(&source);

    assert_eq!(native.records_read, "0");
    assert_eq!(native.records_delivered, "0");
    assert_eq!(native.undelivered_records, "0");
    assert_eq!(native.chunks_delivered, "0");
}

#[test]
fn should_convert_session_statistics() {
    let source = CsvSessionStatistics {
        records_read: 100,
        records_delivered: 99,

        valid_records: 95,
        invalid_records: 4,

        records_with_warnings: 3,

        warning_count: 5,
        error_count: 8,
        fatal_count: 0,

        chunks_delivered: 10,
        payload_bytes_delivered: 8192,
    };

    let native = NativeCsvSessionStatistics::from(&source);

    assert_eq!(native.records_read, "100");
    assert_eq!(native.records_delivered, "99");
    assert_eq!(native.undelivered_records, "1");

    assert_eq!(native.valid_records, "95");
    assert_eq!(native.invalid_records, "4");

    assert_eq!(native.records_with_warnings, "3");

    assert_eq!(native.warning_count, "5");
    assert_eq!(native.error_count, "8");
    assert_eq!(native.fatal_count, "0");

    assert_eq!(native.chunks_delivered, "10");
    assert_eq!(native.payload_bytes_delivered, "8192");
}

#[test]
fn should_preserve_large_statistics_counters() {
    let source = CsvSessionStatistics {
        records_read: u64::MAX,
        records_delivered: u64::MAX - 1,

        payload_bytes_delivered: u64::MAX,

        ..Default::default()
    };

    let native = NativeCsvSessionStatistics::from(&source);

    assert_eq!(native.records_read, u64::MAX.to_string());

    assert_eq!(native.records_delivered, (u64::MAX - 1).to_string(),);

    assert_eq!(native.undelivered_records, "1");

    assert_eq!(native.payload_bytes_delivered, u64::MAX.to_string(),);
}

#[test]
fn should_convert_all_session_states() {
    let cases = [
        (CsvSessionState::Active, "Active"),
        (CsvSessionState::Completed, "Completed"),
        (CsvSessionState::Cancelled, "Cancelled"),
        (CsvSessionState::Failed, "Failed"),
        (CsvSessionState::Closed, "Closed"),
    ];

    for (state, expected) in cases {
        assert_eq!(session_state_name(state), expected);
    }
}

#[test]
fn should_convert_all_encodings() {
    let cases = [
        (CsvEncoding::Utf8, "Utf8"),
        (CsvEncoding::Windows1252, "Windows1252"),
        (CsvEncoding::Utf16Le, "Utf16Le"),
        (CsvEncoding::Utf16Be, "Utf16Be"),
        (CsvEncoding::Auto, "Auto"),
    ];

    for (encoding, expected) in cases {
        assert_eq!(encoding_name(encoding), expected);
    }
}

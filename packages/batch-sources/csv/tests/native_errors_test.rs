use std::io;

use tyorm_batch_csv::bindings::*;
use tyorm_batch_csv::*;

fn position() -> CsvPosition {
    CsvPosition {
        record_number: 1500,
        line_start: 1501,
        line_end: 1503,
        byte_offset: 35891,
    }
}

#[test]
fn should_preserve_all_public_error_codes() {
    let cases = [
        (NativeCsvErrorCode::CsvInvalidOption, "CSV_INVALID_OPTION"),
        (NativeCsvErrorCode::CsvIoError, "CSV_IO_ERROR"),
        (NativeCsvErrorCode::CsvParserError, "CSV_PARSER_ERROR"),
        (
            NativeCsvErrorCode::CsvUnsupportedEncoding,
            "CSV_UNSUPPORTED_ENCODING",
        ),
        (
            NativeCsvErrorCode::CsvInvalidEncoding,
            "CSV_INVALID_ENCODING",
        ),
        (NativeCsvErrorCode::CsvInvalidHeaders, "CSV_INVALID_HEADERS"),
        (
            NativeCsvErrorCode::CsvResourceLimitExceeded,
            "CSV_RESOURCE_LIMIT_EXCEEDED",
        ),
        (NativeCsvErrorCode::CsvRecordRejected, "CSV_RECORD_REJECTED"),
        (NativeCsvErrorCode::CsvSessionClosed, "CSV_SESSION_CLOSED"),
        (NativeCsvErrorCode::CsvCancelled, "CSV_CANCELLED"),
        (NativeCsvErrorCode::CsvInternalError, "CSV_INTERNAL_ERROR"),
        (NativeCsvErrorCode::CsvSessionBusy, "CSV_SESSION_BUSY"),
    ];

    for (code, expected) in cases {
        assert_eq!(code.as_str(), expected);

        assert_eq!(code.to_string(), expected);

        assert_eq!(
            serde_json::to_value(code).unwrap(),
            serde_json::json!(expected),
        );

        let decoded: NativeCsvErrorCode =
            serde_json::from_value(serde_json::json!(expected)).unwrap();

        assert_eq!(decoded, code);
    }
}

#[test]
fn should_convert_invalid_option_error() {
    let error = CsvError::InvalidOption {
        field: "chunk_size",
        reason: "Must be greater than zero".to_owned(),
    };

    let native = NativeCsvError::from(&error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvInvalidOption,);

    assert_eq!(native.details.field.as_deref(), Some("chunk_size"),);

    assert_eq!(
        native.details.reason.as_deref(),
        Some("Must be greater than zero"),
    );

    assert_eq!(native.message, error.to_string());
    assert!(native.position.is_none());
}

#[test]
fn should_convert_real_options_validation_error() {
    let options = NativeCsvReaderOptions {
        chunk_size: Some(0),
        ..Default::default()
    };

    let error = options.into_core().unwrap_err();

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvInvalidOption,);

    assert_eq!(native.details.field.as_deref(), Some("chunk_size"),);
}

#[test]
fn should_convert_io_error() {
    let error = CsvError::Io(io::Error::new(io::ErrorKind::NotFound, "File not found"));

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvIoError,);

    assert_eq!(native.details.io_kind.as_deref(), Some("NotFound"),);

    assert!(native.details.os_error_code.is_none());
}

#[test]
fn should_preserve_os_error_code() {
    let error = CsvError::Io(io::Error::from_raw_os_error(2));

    let native = NativeCsvError::from(error);

    assert_eq!(native.details.os_error_code, Some(2),);
}

#[test]
fn should_convert_permission_denied_error() {
    let error = CsvError::Io(io::Error::new(
        io::ErrorKind::PermissionDenied,
        "Permission denied",
    ));

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvIoError,);

    assert_eq!(native.details.io_kind.as_deref(), Some("PermissionDenied"),);
}

#[test]
fn should_convert_parser_error() {
    let data = b"id,name\n1,\xFF\n";

    let mut reader = csv::ReaderBuilder::new()
        .has_headers(true)
        .from_reader(data.as_slice());

    let error = reader.records().next().unwrap().unwrap_err();

    let native = NativeCsvError::from(CsvError::Parser(error));

    assert_eq!(native.code, NativeCsvErrorCode::CsvParserError,);

    assert!(native.details.reason.is_some());
    assert!(!native.message.is_empty());
}

#[test]
fn should_convert_unsupported_encoding_error() {
    let error = CsvError::UnsupportedEncoding {
        encoding: "UnknownEncoding".to_owned(),
    };

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvUnsupportedEncoding,);

    assert_eq!(native.details.encoding.as_deref(), Some("UnknownEncoding"),);
}

#[test]
fn should_convert_invalid_encoding_error() {
    let error = CsvError::InvalidEncoding { byte_offset: 2048 };

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvInvalidEncoding,);

    assert_eq!(native.details.byte_offset.as_deref(), Some("2048"),);
}

#[test]
fn should_preserve_large_encoding_byte_offset() {
    let error = CsvError::InvalidEncoding {
        byte_offset: u64::MAX,
    };

    let native = NativeCsvError::from(error);

    assert_eq!(
        native.details.byte_offset.as_deref(),
        Some("18446744073709551615"),
    );
}

#[test]
fn should_convert_invalid_headers_error() {
    let error = CsvError::InvalidHeaders {
        reason: "Duplicate header 'id'".to_owned(),
    };

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvInvalidHeaders,);

    assert_eq!(
        native.details.reason.as_deref(),
        Some("Duplicate header 'id'"),
    );
}

#[test]
fn should_convert_real_header_validation_error() {
    let result = CsvReader::new("id,id\n1,2\n".as_bytes(), CsvReaderOptions::default());

    let error = match result {
        Err(error) => error,

        Ok(_) => panic!("Expected duplicate header error"),
    };

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvInvalidHeaders,);

    assert!(native.details.reason.is_some());
}

#[test]
fn should_convert_resource_limit_error() {
    let error = CsvError::ResourceLimitExceeded {
        resource: "chunk_record_bytes",
        limit: 4096,
        actual: 8192,
    };

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvResourceLimitExceeded,);

    assert_eq!(
        native.details.resource.as_deref(),
        Some("chunk_record_bytes"),
    );

    assert_eq!(native.details.limit.as_deref(), Some("4096"),);

    assert_eq!(native.details.actual.as_deref(), Some("8192"),);
}

#[test]
fn should_preserve_large_resource_limits() {
    let error = CsvError::ResourceLimitExceeded {
        resource: "record_bytes",
        limit: usize::MAX - 1,
        actual: usize::MAX,
    };

    let native = NativeCsvError::from(error);

    assert_eq!(native.details.limit, Some((usize::MAX - 1).to_string()),);

    assert_eq!(native.details.actual, Some(usize::MAX.to_string()),);
}

#[test]
fn should_convert_record_rejected_error() {
    let error = CsvError::RecordRejected {
        position: position(),
        reason: "Invalid column count".to_owned(),
    };

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvRecordRejected,);

    assert_eq!(
        native.details.reason.as_deref(),
        Some("Invalid column count"),
    );

    let position = native.position.unwrap();

    assert_eq!(position.record_number, "1500");
    assert_eq!(position.line_start, "1501");
    assert_eq!(position.line_end, "1503");
    assert_eq!(position.byte_offset, "35891");
}

#[test]
fn should_preserve_large_record_positions() {
    let error = CsvError::RecordRejected {
        position: CsvPosition {
            record_number: u64::MAX,
            line_start: u64::MAX,
            line_end: u64::MAX,
            byte_offset: u64::MAX,
        },

        reason: "Invalid record".to_owned(),
    };

    let native = NativeCsvError::from(error);

    let position = native.position.unwrap();

    let expected = u64::MAX.to_string();

    assert_eq!(position.record_number, expected);
    assert_eq!(position.line_start, expected);
    assert_eq!(position.line_end, expected);
    assert_eq!(position.byte_offset, expected);
}

#[test]
fn should_convert_real_fail_fast_error() {
    let options = CsvReaderOptions {
        error_policy: CsvErrorPolicy::FailFast,
        ..Default::default()
    };

    let mut session = CsvSession::new("id,name\n1,Luis\n2\n".as_bytes(), options).unwrap();

    let error = session.next_chunk().unwrap_err();

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvRecordRejected,);

    let position = native.position.unwrap();

    assert_eq!(position.record_number, "2");
}

#[test]
fn should_convert_session_closed_error() {
    let native = NativeCsvError::from(CsvError::SessionClosed);

    assert_eq!(native.code, NativeCsvErrorCode::CsvSessionClosed,);

    assert!(native.position.is_none());

    assert_eq!(native.details.as_ref(), &NativeCsvErrorDetails::default(),);
}

#[test]
fn should_convert_cancelled_error() {
    let native = NativeCsvError::from(CsvError::Cancelled);

    assert_eq!(native.code, NativeCsvErrorCode::CsvCancelled,);

    assert!(native.position.is_none());

    assert_eq!(native.details.as_ref(), &NativeCsvErrorDetails::default(),);
}

#[test]
fn should_convert_real_session_cancellation() {
    let mut session =
        CsvSession::new("id,name\n1,Luis\n".as_bytes(), CsvReaderOptions::default()).unwrap();

    session.cancel();

    let error = session.next_chunk().unwrap_err();

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvCancelled,);
}

#[test]
fn should_convert_real_closed_session_error() {
    let mut session =
        CsvSession::new("id,name\n1,Luis\n".as_bytes(), CsvReaderOptions::default()).unwrap();

    session.close();

    let error = session.next_chunk().unwrap_err();

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvSessionClosed,);
}

#[test]
fn should_convert_internal_error() {
    let error = CsvError::Internal {
        reason: "Unexpected internal state".to_owned(),
    };

    let native = NativeCsvError::from(error);

    assert_eq!(native.code, NativeCsvErrorCode::CsvInternalError,);

    assert_eq!(
        native.details.reason.as_deref(),
        Some("Unexpected internal state"),
    );
}

#[test]
fn should_include_transport_prefix() {
    let native = NativeCsvError::from(CsvError::Cancelled);

    let message = native.to_transport_message().unwrap();

    assert!(message.starts_with(CSV_ERROR_PREFIX));
}

#[test]
fn should_include_protocol_version() {
    let native = NativeCsvError::from(CsvError::Cancelled);

    let json = serde_json::to_value(&native).unwrap();

    assert_eq!(json["version"], CSV_ERROR_PROTOCOL_VERSION,);
}

#[test]
fn should_omit_unused_optional_properties() {
    let native = NativeCsvError::from(CsvError::Cancelled);

    let json = serde_json::to_value(&native).unwrap();

    assert!(json.get("position").is_none());

    assert_eq!(json["details"], serde_json::json!({}),);
}

#[test]
fn should_serialize_position_using_camel_case() {
    let native = NativeCsvError::from(CsvError::RecordRejected {
        position: position(),
        reason: "Invalid record".to_owned(),
    });

    let json = serde_json::to_value(&native).unwrap();

    assert_eq!(json["position"]["recordNumber"], "1500",);

    assert_eq!(json["position"]["lineStart"], "1501",);

    assert_eq!(json["position"]["lineEnd"], "1503",);

    assert_eq!(json["position"]["byteOffset"], "35891",);
}

#[test]
fn should_preserve_unicode_error_messages() {
    let native = NativeCsvError::from(CsvError::InvalidHeaders {
        reason: "Encabezado inválido: 東京 😀".to_owned(),
    });

    let message = native.to_transport_message().unwrap();

    let decoded = NativeCsvError::from_transport_message(&message).unwrap();

    assert_eq!(decoded, native);
}

#[test]
fn should_preserve_special_characters_in_messages() {
    let native = NativeCsvError::from(CsvError::Internal {
        reason: "Value: \"test\"\nPath: C:\\data".to_owned(),
    });

    let message = native.to_transport_message().unwrap();

    let decoded = NativeCsvError::from_transport_message(&message).unwrap();

    assert_eq!(decoded, native);
}

#[test]
fn should_round_trip_structured_error() {
    let original = NativeCsvError::from(CsvError::RecordRejected {
        position: position(),
        reason: "Missing column".to_owned(),
    });

    let message = original.to_transport_message().unwrap();

    let decoded = NativeCsvError::from_transport_message(&message).unwrap();

    assert_eq!(decoded, original);
}

#[test]
fn should_reject_message_without_prefix() {
    let message = "Unexpected JavaScript error";

    assert!(NativeCsvError::from_transport_message(message,).is_none());
}

#[test]
fn should_reject_invalid_json() {
    let message = format!("{CSV_ERROR_PREFIX}invalid-json");

    assert!(NativeCsvError::from_transport_message(&message,).is_none());
}

#[test]
fn should_reject_unsupported_protocol_version() {
    let mut native = NativeCsvError::from(CsvError::Cancelled);

    native.version = 999;

    let message = native.to_transport_message().unwrap();

    assert!(NativeCsvError::from_transport_message(&message,).is_none());
}

#[test]
fn should_reject_unknown_error_code() {
    let json = serde_json::json!({
        "version": CSV_ERROR_PROTOCOL_VERSION,
        "code": "CSV_UNKNOWN_ERROR",
        "message": "Unknown error",
        "details": {}
    });

    let message = format!("{CSV_ERROR_PREFIX}{json}");

    assert!(NativeCsvError::from_transport_message(&message,).is_none());
}

#[test]
fn should_reject_incomplete_error_payload() {
    let json = serde_json::json!({
        "version": CSV_ERROR_PROTOCOL_VERSION,
        "code": "CSV_CANCELLED"
    });

    let message = format!("{CSV_ERROR_PREFIX}{json}");

    assert!(NativeCsvError::from_transport_message(&message,).is_none());
}

#[test]
fn should_convert_native_error_to_napi_error() {
    let native = NativeCsvError::from(CsvError::Cancelled);

    let error = native.into_napi_error();

    assert_eq!(error.status, napi::Status::GenericFailure,);

    assert!(error.reason.starts_with(CSV_ERROR_PREFIX,));
}

#[test]
fn should_preserve_structured_error_in_napi_reason() {
    let error = to_napi_error(CsvError::ResourceLimitExceeded {
        resource: "chunk_record_bytes",
        limit: 4096,
        actual: 8192,
    });

    let decoded = NativeCsvError::from_transport_message(&error.reason).unwrap();

    assert_eq!(decoded.code, NativeCsvErrorCode::CsvResourceLimitExceeded,);

    assert_eq!(decoded.details.limit.as_deref(), Some("4096"),);

    assert_eq!(decoded.details.actual.as_deref(), Some("8192"),);
}

#[test]
fn should_preserve_record_position_in_napi_error() {
    let error = to_napi_error(CsvError::RecordRejected {
        position: position(),
        reason: "Invalid record".to_owned(),
    });

    let decoded = NativeCsvError::from_transport_message(&error.reason).unwrap();

    let position = decoded.position.unwrap();

    assert_eq!(position.record_number, "1500");
    assert_eq!(position.byte_offset, "35891");
}

// ============================================================
// Native session errors
// ============================================================

#[test]
fn should_create_session_busy_error() {
    let error = NativeCsvError::session_busy();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionBusy,);

    assert_eq!(error.version, CSV_ERROR_PROTOCOL_VERSION,);

    assert!(error.position.is_none());

    assert!(!error.message.is_empty());
}

#[test]
fn should_preserve_session_busy_in_transport() {
    let original = NativeCsvError::session_busy();

    let message = original.to_transport_message().unwrap();

    assert!(message.starts_with(CSV_ERROR_PREFIX));

    let restored = NativeCsvError::from_transport_message(&message).unwrap();

    assert_eq!(original, restored);

    assert_eq!(restored.code.as_str(), "CSV_SESSION_BUSY",);
}

#[test]
fn should_create_native_internal_error() {
    let error = NativeCsvError::internal("Unexpected native failure");

    assert_eq!(error.code, NativeCsvErrorCode::CsvInternalError,);

    assert_eq!(
        error.details.reason.as_deref(),
        Some("Unexpected native failure"),
    );

    assert!(error.position.is_none());
}

// ============================================================
// Native error memory representation
// ============================================================

#[test]
fn should_keep_native_error_size_below_limit() {
    let size = std::mem::size_of::<NativeCsvError>();

    assert!(size <= 64, "NativeCsvError is too large: {size} bytes");
}

#[test]
fn should_preserve_boxed_error_details() {
    let error = NativeCsvError::internal("Simulated internal failure");

    assert_eq!(
        error.details.reason.as_deref(),
        Some("Simulated internal failure"),
    );

    let message = error.to_transport_message().unwrap();

    let restored = NativeCsvError::from_transport_message(&message).unwrap();

    assert_eq!(error, restored);

    assert_eq!(
        restored.details.reason.as_deref(),
        Some("Simulated internal failure"),
    );
}

#[test]
fn should_preserve_boxed_error_position() {
    use tyorm_batch_csv::{CsvError, CsvPosition};

    let error = NativeCsvError::from(CsvError::RecordRejected {
        position: CsvPosition {
            record_number: 2,
            line_start: 3,
            line_end: 3,
            byte_offset: 16,
        },
        reason: "Invalid column count".to_owned(),
    });

    let message = error.to_transport_message().unwrap();

    let restored = NativeCsvError::from_transport_message(&message).unwrap();

    assert_eq!(error, restored);

    let position = restored.position.unwrap();

    assert_eq!(position.record_number, "2");
    assert_eq!(position.line_start, "3");
    assert_eq!(position.line_end, "3");
    assert_eq!(position.byte_offset, "16");
}

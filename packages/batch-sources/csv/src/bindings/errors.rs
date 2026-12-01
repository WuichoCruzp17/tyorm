use serde::{Deserialize, Serialize};

use crate::contracts::CsvPosition;
use crate::errors::CsvError;

use super::state::encoding_name;

pub const CSV_ERROR_PROTOCOL_VERSION: u32 = 1;

pub const CSV_ERROR_PREFIX: &str = "TYORM_CSV_ERROR:";

// ============================================================
// Error codes
// ============================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum NativeCsvErrorCode {
    CsvInvalidOption,
    CsvIoError,
    CsvParserError,
    CsvUnsupportedEncoding,
    CsvInvalidEncoding,
    CsvEncodingMismatch,
    CsvInvalidHeaders,
    CsvResourceLimitExceeded,
    CsvRecordRejected,
    CsvSessionClosed,
    CsvCancelled,
    CsvInternalError,
    CsvSessionBusy,
}

impl NativeCsvErrorCode {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::CsvInvalidOption => "CSV_INVALID_OPTION",
            Self::CsvIoError => "CSV_IO_ERROR",
            Self::CsvParserError => "CSV_PARSER_ERROR",
            Self::CsvUnsupportedEncoding => "CSV_UNSUPPORTED_ENCODING",
            Self::CsvInvalidEncoding => "CSV_INVALID_ENCODING",
            Self::CsvEncodingMismatch => "CSV_ENCODING_MISMATCH",
            Self::CsvInvalidHeaders => "CSV_INVALID_HEADERS",
            Self::CsvResourceLimitExceeded => "CSV_RESOURCE_LIMIT_EXCEEDED",
            Self::CsvRecordRejected => "CSV_RECORD_REJECTED",
            Self::CsvSessionClosed => "CSV_SESSION_CLOSED",
            Self::CsvCancelled => "CSV_CANCELLED",
            Self::CsvInternalError => "CSV_INTERNAL_ERROR",
            Self::CsvSessionBusy => "CSV_SESSION_BUSY",
        }
    }
}

impl std::fmt::Display for NativeCsvErrorCode {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(self.as_str())
    }
}

// ============================================================
// Error position
// ============================================================

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeCsvErrorPosition {
    pub record_number: String,
    pub line_start: String,
    pub line_end: String,
    pub byte_offset: String,
}

impl From<CsvPosition> for NativeCsvErrorPosition {
    fn from(position: CsvPosition) -> Self {
        Self {
            record_number: position.record_number.to_string(),
            line_start: position.line_start.to_string(),
            line_end: position.line_end.to_string(),
            byte_offset: position.byte_offset.to_string(),
        }
    }
}

// ============================================================
// Error details
// ============================================================

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeCsvErrorDetails {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub encoding: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub requested_encoding: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub detected_encoding: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub byte_offset: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub resource: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub actual: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub io_kind: Option<String>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub os_error_code: Option<i32>,
}

// ============================================================
// Native CSV error
// ============================================================

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeCsvError {
    pub version: u32,

    pub code: NativeCsvErrorCode,

    pub message: String,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<Box<NativeCsvErrorPosition>>,

    pub details: Box<NativeCsvErrorDetails>,
}

impl NativeCsvError {
    fn new(code: NativeCsvErrorCode, message: String) -> Self {
        Self {
            version: CSV_ERROR_PROTOCOL_VERSION,
            code,
            message,
            position: None,
            details: Box::default(),
        }
    }

    pub fn internal(reason: impl Into<String>) -> Self {
        Self::from(CsvError::Internal {
            reason: reason.into(),
        })
    }

    // --------------------------------------------------------
    // Transport protocol
    // --------------------------------------------------------

    pub fn to_transport_message(&self) -> Result<String, serde_json::Error> {
        let json = serde_json::to_string(self)?;

        Ok(format!("{CSV_ERROR_PREFIX}{json}"))
    }

    pub fn from_transport_message(message: &str) -> Option<Self> {
        let json = message.strip_prefix(CSV_ERROR_PREFIX)?;

        let error: Self = serde_json::from_str(json).ok()?;

        if error.version != CSV_ERROR_PROTOCOL_VERSION {
            return None;
        }

        Some(error)
    }

    pub fn session_busy() -> Self {
        Self::new(
            NativeCsvErrorCode::CsvSessionBusy,
            "CSV session already has an operation in progress".to_owned(),
        )
    }

    // --------------------------------------------------------
    // NAPI error conversion
    // --------------------------------------------------------

    pub fn into_napi_error(self) -> napi::Error {
        match self.to_transport_message() {
            Ok(message) => napi::Error::new(napi::Status::GenericFailure, message),

            Err(error) => {
                let fallback = Self::new(
                    NativeCsvErrorCode::CsvInternalError,
                    format!("Failed to serialize CSV error: {error}"),
                );

                let message = fallback
                    .to_transport_message()
                    .unwrap_or_else(|_| "Failed to serialize CSV error".to_owned());

                napi::Error::new(napi::Status::GenericFailure, message)
            }
        }
    }
}

// ============================================================
// Core error conversion
// ============================================================

impl From<&CsvError> for NativeCsvError {
    fn from(error: &CsvError) -> Self {
        let message = error.to_string();

        match error {
            CsvError::InvalidOption { field, reason } => {
                let mut native = Self::new(NativeCsvErrorCode::CsvInvalidOption, message);

                native.details.field = Some((*field).to_owned());

                native.details.reason = Some(reason.clone());

                native
            }

            CsvError::Io(error) => {
                let mut native = Self::new(NativeCsvErrorCode::CsvIoError, message);

                native.details.io_kind = Some(format!("{:?}", error.kind()));

                native.details.os_error_code = error.raw_os_error();

                native
            }

            CsvError::Parser(error) => {
                let mut native = Self::new(NativeCsvErrorCode::CsvParserError, message);

                native.details.reason = Some(error.to_string());

                native
            }

            CsvError::UnsupportedEncoding { encoding } => {
                let mut native = Self::new(NativeCsvErrorCode::CsvUnsupportedEncoding, message);

                native.details.encoding = Some(encoding.clone());

                native
            }

            CsvError::InvalidEncoding { byte_offset } => {
                let mut native = Self::new(NativeCsvErrorCode::CsvInvalidEncoding, message);

                native.details.byte_offset = Some(byte_offset.to_string());

                native
            }

            CsvError::EncodingMismatch {
                requested,
                detected,
            } => {
                let mut native = Self::new(NativeCsvErrorCode::CsvEncodingMismatch, message);

                native.details.requested_encoding = Some(encoding_name(*requested).to_owned());

                native.details.detected_encoding = Some(encoding_name(*detected).to_owned());

                native
            }

            CsvError::InvalidHeaders { reason } => {
                let mut native = Self::new(NativeCsvErrorCode::CsvInvalidHeaders, message);

                native.details.reason = Some(reason.clone());

                native
            }

            CsvError::ResourceLimitExceeded {
                resource,
                limit,
                actual,
            } => {
                let mut native = Self::new(NativeCsvErrorCode::CsvResourceLimitExceeded, message);

                native.details.resource = Some((*resource).to_owned());

                native.details.limit = Some(limit.to_string());

                native.details.actual = Some(actual.to_string());

                native
            }

            CsvError::RecordRejected { position, reason } => {
                let mut native = Self::new(NativeCsvErrorCode::CsvRecordRejected, message);

                native.position = Some(Box::new((*position).into()));

                native.details.reason = Some(reason.clone());

                native
            }

            CsvError::SessionClosed => Self::new(NativeCsvErrorCode::CsvSessionClosed, message),

            CsvError::Cancelled => Self::new(NativeCsvErrorCode::CsvCancelled, message),

            CsvError::Internal { reason } => {
                let mut native = Self::new(NativeCsvErrorCode::CsvInternalError, message);

                native.details.reason = Some(reason.clone());

                native
            }
        }
    }
}

impl From<CsvError> for NativeCsvError {
    fn from(error: CsvError) -> Self {
        Self::from(&error)
    }
}

// ============================================================
// Public conversion helper
// ============================================================

pub fn to_napi_error(error: CsvError) -> napi::Error {
    NativeCsvError::from(error).into_napi_error()
}

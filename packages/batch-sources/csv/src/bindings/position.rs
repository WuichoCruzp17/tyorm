use napi_derive::napi;

use crate::contracts::CsvPosition;

#[napi(object)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NativeCsvPosition {
    pub record_number: String,
    pub line_start: String,
    pub line_end: String,
    pub byte_offset: String,
}

impl From<CsvPosition> for NativeCsvPosition {
    fn from(position: CsvPosition) -> Self {
        Self {
            record_number: position.record_number.to_string(),
            line_start: position.line_start.to_string(),
            line_end: position.line_end.to_string(),
            byte_offset: position.byte_offset.to_string(),
        }
    }
}

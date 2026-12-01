use napi_derive::napi;

use crate::contracts::CsvSessionStatistics;

#[napi(object)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NativeCsvSessionStatistics {
    pub records_read: String,
    pub records_delivered: String,
    pub undelivered_records: String,

    pub valid_records: String,
    pub invalid_records: String,

    pub records_with_warnings: String,

    pub warning_count: String,
    pub error_count: String,
    pub fatal_count: String,

    pub chunks_delivered: String,
    pub payload_bytes_delivered: String,
}

impl From<&CsvSessionStatistics> for NativeCsvSessionStatistics {
    fn from(statistics: &CsvSessionStatistics) -> Self {
        Self {
            records_read: statistics.records_read.to_string(),

            records_delivered: statistics.records_delivered.to_string(),

            undelivered_records: statistics.undelivered_records().to_string(),

            valid_records: statistics.valid_records.to_string(),

            invalid_records: statistics.invalid_records.to_string(),

            records_with_warnings: statistics.records_with_warnings.to_string(),

            warning_count: statistics.warning_count.to_string(),

            error_count: statistics.error_count.to_string(),

            fatal_count: statistics.fatal_count.to_string(),

            chunks_delivered: statistics.chunks_delivered.to_string(),

            payload_bytes_delivered: statistics.payload_bytes_delivered.to_string(),
        }
    }
}

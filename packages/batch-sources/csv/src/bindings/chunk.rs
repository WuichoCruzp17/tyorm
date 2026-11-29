use napi_derive::napi;

use crate::contracts::CsvChunk;

use super::record::NativeCsvRecord;

#[napi(object)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NativeCsvChunk {
    pub chunk_number: String,

    pub records: Vec<NativeCsvRecord>,

    pub payload_bytes: String,

    pub record_count: String,
    pub valid_count: String,
    pub invalid_count: String,
}

impl From<CsvChunk> for NativeCsvChunk {
    fn from(chunk: CsvChunk) -> Self {
        let record_count = chunk.len();
        let valid_count = chunk.valid_count();
        let invalid_count = record_count - valid_count;

        Self {
            chunk_number: chunk.chunk_number.to_string(),

            payload_bytes: chunk.payload_bytes.to_string(),

            record_count: record_count.to_string(),
            valid_count: valid_count.to_string(),
            invalid_count: invalid_count.to_string(),

            records: chunk
                .records
                .into_iter()
                .map(NativeCsvRecord::from)
                .collect(),
        }
    }
}

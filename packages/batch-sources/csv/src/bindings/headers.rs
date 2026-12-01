use napi_derive::napi;

use crate::contracts::CsvHeaders;

#[napi(object)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NativeCsvHeaders {
    pub names: Vec<String>,
    pub original_names: Vec<String>,

    pub count: String,

    pub was_normalized: bool,
    pub normalized_count: String,
}

impl From<&CsvHeaders> for NativeCsvHeaders {
    fn from(headers: &CsvHeaders) -> Self {
        Self {
            names: headers.names().to_vec(),

            original_names: headers.original_names().to_vec(),

            count: headers.len().to_string(),

            was_normalized: headers.was_normalized(),

            normalized_count: headers.normalized_count().to_string(),
        }
    }
}

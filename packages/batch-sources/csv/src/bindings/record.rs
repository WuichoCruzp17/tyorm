use napi_derive::napi;

use crate::contracts::RawBatchRecord;

use super::anomaly::NativeCsvAnomaly;
use super::position::NativeCsvPosition;

#[napi(object)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NativeCsvRecord {
    pub position: NativeCsvPosition,
    pub values: Vec<String>,
    pub anomalies: Vec<NativeCsvAnomaly>,

    pub valid: bool,
    pub has_anomalies: bool,
}

impl From<RawBatchRecord> for NativeCsvRecord {
    fn from(record: RawBatchRecord) -> Self {
        let valid = record.is_valid();
        let has_anomalies = record.has_anomalies();

        Self {
            position: record.position.into(),

            values: record.values,

            anomalies: record
                .anomalies
                .into_iter()
                .map(NativeCsvAnomaly::from)
                .collect(),

            valid,
            has_anomalies,
        }
    }
}

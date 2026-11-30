use napi_derive::napi;

use crate::contracts::{AnomalySeverity, CsvAnomaly, CsvAnomalyCode};

#[napi(object)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NativeCsvAnomaly {
    pub code: String,
    pub severity: String,
    pub column_index: Option<String>,
    pub message: String,
}

impl From<CsvAnomaly> for NativeCsvAnomaly {
    fn from(anomaly: CsvAnomaly) -> Self {
        Self {
            code: anomaly_code_name(anomaly.code).to_owned(),

            severity: severity_name(anomaly.severity).to_owned(),

            column_index: anomaly.column_index.map(|index| index.to_string()),

            message: anomaly.message,
        }
    }
}

fn severity_name(severity: AnomalySeverity) -> &'static str {
    match severity {
        AnomalySeverity::Warning => "Warning",
        AnomalySeverity::Error => "Error",
        AnomalySeverity::Fatal => "Fatal",
    }
}

fn anomaly_code_name(code: CsvAnomalyCode) -> &'static str {
    match code {
        CsvAnomalyCode::InvalidEncoding => "InvalidEncoding",
        CsvAnomalyCode::InvalidColumnCount => "InvalidColumnCount",
        CsvAnomalyCode::MissingColumn => "MissingColumn",
        CsvAnomalyCode::UnexpectedColumn => "UnexpectedColumn",
        CsvAnomalyCode::DuplicateHeader => "DuplicateHeader",
        CsvAnomalyCode::EmptyHeader => "EmptyHeader",
        CsvAnomalyCode::MalformedRecord => "MalformedRecord",
        CsvAnomalyCode::UnclosedQuote => "UnclosedQuote",
        CsvAnomalyCode::ControlCharacter => "ControlCharacter",
        CsvAnomalyCode::NullByte => "NullByte",
        CsvAnomalyCode::SuspiciousCharacter => "SuspiciousCharacter",
        CsvAnomalyCode::FieldTooLarge => "FieldTooLarge",
        CsvAnomalyCode::RecordTooLarge => "RecordTooLarge",
        CsvAnomalyCode::TooManyColumns => "TooManyColumns",
    }
}

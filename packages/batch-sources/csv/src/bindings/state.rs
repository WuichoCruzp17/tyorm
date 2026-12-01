use crate::contracts::{CsvEncoding, CsvSessionState};

pub fn session_state_name(state: CsvSessionState) -> &'static str {
    match state {
        CsvSessionState::Active => "Active",
        CsvSessionState::Completed => "Completed",
        CsvSessionState::Cancelled => "Cancelled",
        CsvSessionState::Failed => "Failed",
        CsvSessionState::Closed => "Closed",
    }
}

pub fn encoding_name(encoding: CsvEncoding) -> &'static str {
    match encoding {
        CsvEncoding::Utf8 => "Utf8",
        CsvEncoding::Windows1252 => "Windows1252",
        CsvEncoding::Utf16Le => "Utf16Le",
        CsvEncoding::Utf16Be => "Utf16Be",
        CsvEncoding::Auto => "Auto",
    }
}

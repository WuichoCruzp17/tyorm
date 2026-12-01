use napi_derive::napi;

use crate::contracts::{CsvEncoding, CsvErrorPolicy, CsvReaderOptions, CsvTrim};

use crate::errors::{CsvError, CsvResult};

#[napi(object)]
#[derive(Debug, Default, Clone)]
pub struct NativeCsvReaderOptions {
    pub delimiter: Option<String>,
    pub quote: Option<String>,
    pub escape: Option<String>,

    pub double_quote: Option<bool>,
    pub has_headers: Option<bool>,

    pub encoding: Option<String>,
    pub trim: Option<String>,
    pub error_policy: Option<String>,

    pub chunk_size: Option<u32>,
    pub max_columns: Option<u32>,
    pub max_field_bytes: Option<u32>,
    pub max_record_bytes: Option<u32>,
    pub max_chunk_bytes: Option<u32>,
}

impl NativeCsvReaderOptions {
    pub fn into_core(self) -> CsvResult<CsvReaderOptions> {
        let defaults = CsvReaderOptions::default();

        let options = CsvReaderOptions {
            delimiter: match self.delimiter {
                Some(value) => Self::parse_character("delimiter", &value)?,
                None => defaults.delimiter,
            },

            quote: match self.quote {
                Some(value) => Self::parse_character("quote", &value)?,
                None => defaults.quote,
            },

            escape: match self.escape {
                Some(value) => Some(Self::parse_character("escape", &value)?),
                None => defaults.escape,
            },

            double_quote: self.double_quote.unwrap_or(defaults.double_quote),

            has_headers: self.has_headers.unwrap_or(defaults.has_headers),

            encoding: match self.encoding {
                Some(value) => Self::parse_encoding(&value)?,
                None => defaults.encoding,
            },

            trim: match self.trim {
                Some(value) => Self::parse_trim(&value)?,
                None => defaults.trim,
            },

            error_policy: match self.error_policy {
                Some(value) => Self::parse_error_policy(&value)?,
                None => defaults.error_policy,
            },

            chunk_size: self
                .chunk_size
                .map(|value| value as usize)
                .unwrap_or(defaults.chunk_size),

            max_columns: self
                .max_columns
                .map(|value| value as usize)
                .unwrap_or(defaults.max_columns),

            max_field_bytes: self
                .max_field_bytes
                .map(|value| value as usize)
                .unwrap_or(defaults.max_field_bytes),

            max_record_bytes: self
                .max_record_bytes
                .map(|value| value as usize)
                .unwrap_or(defaults.max_record_bytes),

            max_chunk_bytes: self
                .max_chunk_bytes
                .map(|value| value as usize)
                .unwrap_or(defaults.max_chunk_bytes),
        };

        options.validate()?;

        Ok(options)
    }

    fn parse_character(field: &'static str, value: &str) -> CsvResult<u8> {
        match value.as_bytes() {
            [byte] if byte.is_ascii() => Ok(*byte),

            _ => Err(Self::invalid(field, "Expected exactly one ASCII character")),
        }
    }

    fn parse_encoding(value: &str) -> CsvResult<CsvEncoding> {
        match value {
            "Utf8" => Ok(CsvEncoding::Utf8),
            "Windows1252" => Ok(CsvEncoding::Windows1252),
            "Utf16Le" => Ok(CsvEncoding::Utf16Le),
            "Utf16Be" => Ok(CsvEncoding::Utf16Be),
            "Auto" => Ok(CsvEncoding::Auto),

            _ => Err(Self::invalid(
                "encoding",
                format!("Unsupported encoding '{value}'"),
            )),
        }
    }

    fn parse_trim(value: &str) -> CsvResult<CsvTrim> {
        match value {
            "None" => Ok(CsvTrim::None),
            "Headers" => Ok(CsvTrim::Headers),
            "Fields" => Ok(CsvTrim::Fields),
            "All" => Ok(CsvTrim::All),

            _ => Err(Self::invalid(
                "trim",
                format!("Unsupported trim policy '{value}'"),
            )),
        }
    }

    fn parse_error_policy(value: &str) -> CsvResult<CsvErrorPolicy> {
        match value {
            "FailFast" => Ok(CsvErrorPolicy::FailFast),

            "ContinueOnError" => Ok(CsvErrorPolicy::ContinueOnError),

            _ => Err(Self::invalid(
                "error_policy",
                format!("Unsupported error policy '{value}'"),
            )),
        }
    }

    fn invalid(field: &'static str, reason: impl Into<String>) -> CsvError {
        CsvError::InvalidOption {
            field,
            reason: reason.into(),
        }
    }
}

impl TryFrom<NativeCsvReaderOptions> for CsvReaderOptions {
    type Error = CsvError;

    fn try_from(options: NativeCsvReaderOptions) -> Result<Self, Self::Error> {
        options.into_core()
    }
}

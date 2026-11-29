pub mod anomaly;
pub mod chunk;
pub mod headers;
pub mod options;
pub mod position;
pub mod record;
pub mod state;
pub mod statistics;

pub use anomaly::NativeCsvAnomaly;
pub use chunk::NativeCsvChunk;
pub use headers::NativeCsvHeaders;
pub use options::NativeCsvReaderOptions;
pub use position::NativeCsvPosition;
pub use record::NativeCsvRecord;
pub use statistics::NativeCsvSessionStatistics;

pub use state::{encoding_name, session_state_name};

pub mod errors;

pub use errors::{
    CSV_ERROR_PREFIX, CSV_ERROR_PROTOCOL_VERSION, NativeCsvError, NativeCsvErrorCode,
    NativeCsvErrorDetails, NativeCsvErrorPosition, to_napi_error,
};

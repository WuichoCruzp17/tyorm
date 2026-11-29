pub mod anomaly;
pub mod chunk;
pub mod errors;
pub mod headers;
pub mod operation_guard;
pub mod options;
pub mod position;
pub mod record;
pub mod session;
pub mod session_handle;
pub mod state;
pub mod statistics;
pub mod tasks;

pub use anomaly::NativeCsvAnomaly;
pub use chunk::NativeCsvChunk;
pub use headers::NativeCsvHeaders;
pub use options::NativeCsvReaderOptions;
pub use position::NativeCsvPosition;
pub use record::NativeCsvRecord;
pub use session::NativeCsvSession;
pub use statistics::NativeCsvSessionStatistics;

pub use state::{encoding_name, session_state_name};

pub use errors::{
    CSV_ERROR_PREFIX, CSV_ERROR_PROTOCOL_VERSION, NativeCsvError, NativeCsvErrorCode,
    NativeCsvErrorDetails, NativeCsvErrorPosition, to_napi_error,
};

pub mod session_control;

pub use session_control::{
    NativeControlState, NativeSessionCloseGuard, NativeSessionControl, NativeSessionOperationGuard,
};

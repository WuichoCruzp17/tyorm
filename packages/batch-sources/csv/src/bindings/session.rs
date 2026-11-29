use std::path::PathBuf;

use napi::{Result, bindgen_prelude::AsyncTask};

use napi_derive::napi;

use super::{
    NativeCsvReaderOptions,
    errors::to_napi_error,
    session_handle::NativeSessionHandle,
    tasks::{
        CloseSessionTask, HeadersTask, NextChunkTask, OpenSessionTask, StateTask, StatisticsTask,
    },
};

// ============================================================
// Native CSV session
// ============================================================

#[napi]
pub struct NativeCsvSession {
    handle: NativeSessionHandle,
}

// ============================================================
// Internal constructor
// ============================================================

impl NativeCsvSession {
    pub(crate) fn from_handle(handle: NativeSessionHandle) -> Self {
        Self { handle }
    }
}

// ============================================================
// Public NAPI interface
// ============================================================

#[napi]
impl NativeCsvSession {
    // --------------------------------------------------------
    // Open session
    // --------------------------------------------------------

    #[napi(ts_return_type = "Promise<NativeCsvSession>")]
    pub fn open(
        path: String,
        options: Option<NativeCsvReaderOptions>,
    ) -> Result<AsyncTask<OpenSessionTask>> {
        let options = options
            .unwrap_or_default()
            .into_core()
            .map_err(to_napi_error)?;

        let task = OpenSessionTask::new(PathBuf::from(path), options);

        Ok(AsyncTask::new(task))
    }

    // --------------------------------------------------------
    // Read next chunk
    // --------------------------------------------------------

    #[napi(ts_return_type = "Promise<NativeCsvChunk | null | undefined>")]
    pub fn next_chunk(&self) -> Result<AsyncTask<NextChunkTask>> {
        let operation = self
            .handle
            .acquire_operation()
            .map_err(|error| error.into_napi_error())?;

        let task = NextChunkTask::new(self.handle.clone(), operation);

        Ok(AsyncTask::new(task))
    }

    // --------------------------------------------------------
    // Headers
    // --------------------------------------------------------

    #[napi(ts_return_type = "Promise<NativeCsvHeaders | null | undefined>")]
    pub fn headers(&self) -> Result<AsyncTask<HeadersTask>> {
        let operation = self
            .handle
            .acquire_operation()
            .map_err(|error| error.into_napi_error())?;

        let task = HeadersTask::new(self.handle.clone(), operation);

        Ok(AsyncTask::new(task))
    }

    // --------------------------------------------------------
    // Statistics
    // --------------------------------------------------------

    #[napi(ts_return_type = "Promise<NativeCsvSessionStatistics>")]
    pub fn statistics(&self) -> Result<AsyncTask<StatisticsTask>> {
        let operation = self
            .handle
            .acquire_operation()
            .map_err(|error| error.into_napi_error())?;

        let task = StatisticsTask::new(self.handle.clone(), operation);

        Ok(AsyncTask::new(task))
    }

    // --------------------------------------------------------
    // Session state
    // --------------------------------------------------------

    #[napi(ts_return_type = "Promise<string>")]
    pub fn state(&self) -> Result<AsyncTask<StateTask>> {
        let operation = self
            .handle
            .acquire_operation()
            .map_err(|error| error.into_napi_error())?;

        let task = StateTask::new(self.handle.clone(), operation);

        Ok(AsyncTask::new(task))
    }

    // --------------------------------------------------------
    // Close session
    // --------------------------------------------------------

    #[napi(ts_return_type = "Promise<void>")]
    pub fn close(&self) -> Result<AsyncTask<CloseSessionTask>> {
        let operation = self
            .handle
            .acquire_operation()
            .map_err(|error| error.into_napi_error())?;

        let task = CloseSessionTask::new(self.handle.clone(), operation);

        Ok(AsyncTask::new(task))
    }
}

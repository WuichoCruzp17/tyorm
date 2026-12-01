use std::path::PathBuf;

use napi::{Result, bindgen_prelude::AsyncTask};

use napi_derive::napi;

use super::{
    NativeCsvReaderOptions,
    errors::to_napi_error,
    session_handle::NativeSessionHandle,
    tasks::{
        CancelSessionTask, CloseSessionTask, HeadersTask, NextChunkTask, OpenSessionTask,
        StateTask, StatisticsTask,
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
// Internal constructors
// ============================================================

impl NativeCsvSession {
    pub(crate) fn from_handle(handle: NativeSessionHandle) -> Self {
        Self { handle }
    }
}

// ============================================================
// Public Node.js API
// ============================================================

#[napi]
impl NativeCsvSession {
    // --------------------------------------------------------
    // Session initialization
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

        Ok(AsyncTask::new(OpenSessionTask::new(
            PathBuf::from(path),
            options,
        )))
    }

    // --------------------------------------------------------
    // Chunk processing
    // --------------------------------------------------------

    #[napi(ts_return_type = "Promise<NativeCsvChunk | null>")]
    pub fn next_chunk(&self) -> Result<AsyncTask<NextChunkTask>> {
        let operation = self
            .handle
            .acquire_operation()
            .map_err(|error| error.into_napi_error())?;

        Ok(AsyncTask::new(NextChunkTask::new(
            self.handle.clone(),
            operation,
        )))
    }

    // --------------------------------------------------------
    // Metadata
    // --------------------------------------------------------

    #[napi(ts_return_type = "Promise<NativeCsvHeaders | null>")]
    pub fn headers(&self) -> Result<AsyncTask<HeadersTask>> {
        let operation = self
            .handle
            .acquire_metadata_operation()
            .map_err(|error| error.into_napi_error())?;

        Ok(AsyncTask::new(HeadersTask::new(
            self.handle.clone(),
            operation,
        )))
    }

    #[napi(ts_return_type = "Promise<NativeCsvSessionStatistics>")]
    pub fn statistics(&self) -> Result<AsyncTask<StatisticsTask>> {
        let operation = self
            .handle
            .acquire_metadata_operation()
            .map_err(|error| error.into_napi_error())?;

        Ok(AsyncTask::new(StatisticsTask::new(
            self.handle.clone(),
            operation,
        )))
    }

    #[napi(ts_return_type = "Promise<string>")]
    pub fn state(&self) -> Result<AsyncTask<StateTask>> {
        let operation = self
            .handle
            .acquire_metadata_operation()
            .map_err(|error| error.into_napi_error())?;

        Ok(AsyncTask::new(StateTask::new(
            self.handle.clone(),
            operation,
        )))
    }

    // --------------------------------------------------------
    // Cancellation
    // --------------------------------------------------------

    #[napi(ts_return_type = "Promise<void>")]
    pub fn cancel(&self) -> AsyncTask<CancelSessionTask> {
        // Publish cancellation immediately,
        // before scheduling the worker.
        self.handle.request_cancel();

        AsyncTask::new(CancelSessionTask::new(self.handle.clone()))
    }

    // --------------------------------------------------------
    // Concurrency state
    // --------------------------------------------------------

    #[napi]
    pub fn is_busy(&self) -> bool {
        self.handle.is_busy()
    }

    // --------------------------------------------------------
    // Session lifecycle
    // --------------------------------------------------------

    #[napi(ts_return_type = "Promise<void>")]
    pub fn close(&self) -> AsyncTask<CloseSessionTask> {
        // Prevent new reads immediately.
        self.handle.request_close();

        // Complete physical cleanup in a worker.
        AsyncTask::new(CloseSessionTask::new(self.handle.clone()))
    }
}

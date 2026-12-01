use std::path::PathBuf;

use napi::{Env, Result, Task};

use crate::contracts::CsvReaderOptions;

use crate::bindings::{session::NativeCsvSession, session_handle::NativeSessionHandle};

use napi_derive::napi;
pub struct OpenSessionTask {
    path: PathBuf,

    options: CsvReaderOptions,
}

impl OpenSessionTask {
    pub fn new(path: PathBuf, options: CsvReaderOptions) -> Self {
        Self { path, options }
    }
}

#[napi]
impl Task for OpenSessionTask {
    type Output = NativeSessionHandle;

    type JsValue = NativeCsvSession;

    fn compute(&mut self) -> Result<Self::Output> {
        NativeSessionHandle::open(&self.path, self.options.clone())
            .map_err(|error| error.into_napi_error())
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(NativeCsvSession::from_handle(output))
    }
}

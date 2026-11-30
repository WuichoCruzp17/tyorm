use napi::{Env, Result, Task};

use napi_derive::napi;

use crate::contracts::CsvChunk;

use crate::bindings::{
    NativeCsvChunk, session_control::NativeSessionOperationGuard,
    session_handle::NativeSessionHandle,
};

pub struct NextChunkTask {
    handle: NativeSessionHandle,

    _operation: NativeSessionOperationGuard,
}

impl NextChunkTask {
    pub fn new(handle: NativeSessionHandle, operation: NativeSessionOperationGuard) -> Self {
        Self {
            handle,
            _operation: operation,
        }
    }
}

#[napi]
impl Task for NextChunkTask {
    type Output = Option<CsvChunk>;

    type JsValue = Option<NativeCsvChunk>;

    fn compute(&mut self) -> Result<Self::Output> {
        self.handle
            .next_chunk()
            .map_err(|error| error.into_napi_error())
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output.map(NativeCsvChunk::from))
    }
}

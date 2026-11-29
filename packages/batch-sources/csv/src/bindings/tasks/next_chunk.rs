use napi::{Env, Result, Task};

use crate::contracts::CsvChunk;

use crate::bindings::{
    NativeCsvChunk, operation_guard::NativeOperationGuard, session_handle::NativeSessionHandle,
};

use napi_derive::napi;

pub struct NextChunkTask {
    handle: NativeSessionHandle,

    _operation: NativeOperationGuard,
}

impl NextChunkTask {
    pub fn new(handle: NativeSessionHandle, operation: NativeOperationGuard) -> Self {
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

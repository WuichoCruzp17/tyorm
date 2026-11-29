use napi::{Env, Result, Task};

use crate::bindings::{operation_guard::NativeOperationGuard, session_handle::NativeSessionHandle};

pub struct CloseSessionTask {
    handle: NativeSessionHandle,

    _operation: NativeOperationGuard,
}

use napi_derive::napi;

impl CloseSessionTask {
    pub fn new(handle: NativeSessionHandle, operation: NativeOperationGuard) -> Self {
        Self {
            handle,
            _operation: operation,
        }
    }
}

#[napi]

impl Task for CloseSessionTask {
    type Output = ();

    type JsValue = ();

    fn compute(&mut self) -> Result<Self::Output> {
        self.handle.close().map_err(|error| error.into_napi_error())
    }

    fn resolve(&mut self, _env: Env, _output: Self::Output) -> Result<Self::JsValue> {
        Ok(())
    }
}

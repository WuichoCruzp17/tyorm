use napi::{Env, Result, Task};

use napi_derive::napi;

use crate::bindings::{
    session_control::NativeSessionOperationGuard, session_handle::NativeSessionHandle,
};

pub struct CloseSessionTask {
    handle: NativeSessionHandle,

    _operation: NativeSessionOperationGuard,
}

impl CloseSessionTask {
    pub fn new(handle: NativeSessionHandle, operation: NativeSessionOperationGuard) -> Self {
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

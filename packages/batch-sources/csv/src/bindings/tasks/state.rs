use napi::{Env, Result, Task};

use crate::contracts::CsvSessionState;

use crate::bindings::{
    operation_guard::NativeOperationGuard, session_handle::NativeSessionHandle, session_state_name,
};

use napi_derive::napi;

pub struct StateTask {
    handle: NativeSessionHandle,

    _operation: NativeOperationGuard,
}

impl StateTask {
    pub fn new(handle: NativeSessionHandle, operation: NativeOperationGuard) -> Self {
        Self {
            handle,
            _operation: operation,
        }
    }
}

#[napi]
impl Task for StateTask {
    type Output = CsvSessionState;

    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        self.handle.state().map_err(|error| error.into_napi_error())
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(session_state_name(output).to_owned())
    }
}

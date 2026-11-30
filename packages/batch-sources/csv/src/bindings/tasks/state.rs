use napi::{Env, Result, Task};

use napi_derive::napi;

use crate::contracts::CsvSessionState;

use crate::bindings::{
    session_control::NativeSessionOperationGuard, session_handle::NativeSessionHandle,
    state::session_state_name,
};

pub struct StateTask {
    handle: NativeSessionHandle,

    _operation: NativeSessionOperationGuard,
}

impl StateTask {
    pub fn new(handle: NativeSessionHandle, operation: NativeSessionOperationGuard) -> Self {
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

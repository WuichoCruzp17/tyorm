use napi::{Env, Result, Task};

use napi_derive::napi;

use crate::bindings::session_handle::NativeSessionHandle;

// ============================================================
// Close session task
// ============================================================

pub struct CloseSessionTask {
    handle: NativeSessionHandle,
}

impl CloseSessionTask {
    pub fn new(handle: NativeSessionHandle) -> Self {
        Self { handle }
    }
}

#[napi]
impl Task for CloseSessionTask {
    type Output = ();

    type JsValue = ();

    fn compute(&mut self) -> Result<Self::Output> {
        self.handle
            .complete_close()
            .map_err(|error| error.into_napi_error())
    }

    fn resolve(&mut self, _env: Env, _output: Self::Output) -> Result<Self::JsValue> {
        Ok(())
    }
}

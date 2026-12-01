use napi::{Env, Result, Task};

use napi_derive::napi;

use crate::contracts::CsvHeaders;

use crate::bindings::{
    NativeCsvHeaders, session_control::NativeSessionOperationGuard,
    session_handle::NativeSessionHandle,
};

pub struct HeadersTask {
    handle: NativeSessionHandle,

    _operation: NativeSessionOperationGuard,
}

impl HeadersTask {
    pub fn new(handle: NativeSessionHandle, operation: NativeSessionOperationGuard) -> Self {
        Self {
            handle,
            _operation: operation,
        }
    }
}

#[napi]
impl Task for HeadersTask {
    type Output = Option<CsvHeaders>;

    type JsValue = Option<NativeCsvHeaders>;

    fn compute(&mut self) -> Result<Self::Output> {
        self.handle
            .headers()
            .map_err(|error| error.into_napi_error())
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output.as_ref().map(NativeCsvHeaders::from))
    }
}

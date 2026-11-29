use napi::{Env, Result, Task};

use crate::contracts::CsvHeaders;

use crate::bindings::{
    NativeCsvHeaders, operation_guard::NativeOperationGuard, session_handle::NativeSessionHandle,
};

use napi_derive::napi;
pub struct HeadersTask {
    handle: NativeSessionHandle,

    _operation: NativeOperationGuard,
}

impl HeadersTask {
    pub fn new(handle: NativeSessionHandle, operation: NativeOperationGuard) -> Self {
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

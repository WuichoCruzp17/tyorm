use napi::{Env, Result, Task};

use crate::contracts::CsvSessionStatistics;

use napi_derive::napi;

use crate::bindings::{
    NativeCsvSessionStatistics, operation_guard::NativeOperationGuard,
    session_handle::NativeSessionHandle,
};

pub struct StatisticsTask {
    handle: NativeSessionHandle,

    _operation: NativeOperationGuard,
}

impl StatisticsTask {
    pub fn new(handle: NativeSessionHandle, operation: NativeOperationGuard) -> Self {
        Self {
            handle,
            _operation: operation,
        }
    }
}

#[napi]
impl Task for StatisticsTask {
    type Output = CsvSessionStatistics;

    type JsValue = NativeCsvSessionStatistics;

    fn compute(&mut self) -> Result<Self::Output> {
        self.handle
            .statistics()
            .map_err(|error| error.into_napi_error())
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(NativeCsvSessionStatistics::from(&output))
    }
}

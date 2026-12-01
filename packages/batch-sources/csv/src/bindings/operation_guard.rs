use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use super::errors::NativeCsvError;

#[derive(Debug)]
pub struct NativeOperationGuard {
    busy: Arc<AtomicBool>,
}

impl NativeOperationGuard {
    pub fn acquire(busy: Arc<AtomicBool>) -> Result<Self, NativeCsvError> {
        let acquired = busy.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire);

        match acquired {
            Ok(_) => Ok(Self { busy }),

            Err(_) => Err(NativeCsvError::session_busy()),
        }
    }
}

impl Drop for NativeOperationGuard {
    fn drop(&mut self) {
        self.busy.store(false, Ordering::Release);
    }
}

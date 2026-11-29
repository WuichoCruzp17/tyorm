use std::fs::File;
use std::path::Path;

use std::sync::{Arc, Mutex};

use std::sync::atomic::AtomicBool;

use crate::contracts::{
    CsvChunk, CsvHeaders, CsvReaderOptions, CsvSessionState, CsvSessionStatistics,
};

use crate::streaming::CsvSession;

use super::errors::NativeCsvError;
use super::operation_guard::NativeOperationGuard;

#[derive(Clone)]
pub struct NativeSessionHandle {
    session: Arc<Mutex<CsvSession<File>>>,

    busy: Arc<AtomicBool>,
}

impl NativeSessionHandle {
    pub fn open(path: impl AsRef<Path>, options: CsvReaderOptions) -> Result<Self, NativeCsvError> {
        let session = CsvSession::from_path(path, options).map_err(NativeCsvError::from)?;

        Ok(Self::new(session))
    }

    pub fn new(session: CsvSession<File>) -> Self {
        Self {
            session: Arc::new(Mutex::new(session)),

            busy: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn acquire_operation(&self) -> Result<NativeOperationGuard, NativeCsvError> {
        NativeOperationGuard::acquire(Arc::clone(&self.busy))
    }

    fn with_session<T>(
        &self,
        operation: impl FnOnce(&mut CsvSession<File>) -> Result<T, NativeCsvError>,
    ) -> Result<T, NativeCsvError> {
        let mut session = self
            .session
            .lock()
            .map_err(|_| NativeCsvError::internal("CSV session mutex is poisoned"))?;

        operation(&mut session)
    }

    pub fn next_chunk(&self) -> Result<Option<CsvChunk>, NativeCsvError> {
        self.with_session(|session| session.next_chunk().map_err(NativeCsvError::from))
    }

    pub fn headers(&self) -> Result<Option<CsvHeaders>, NativeCsvError> {
        self.with_session(|session| Ok(session.header_metadata().cloned()))
    }

    pub fn statistics(&self) -> Result<CsvSessionStatistics, NativeCsvError> {
        self.with_session(|session| Ok(session.statistics().clone()))
    }

    pub fn state(&self) -> Result<CsvSessionState, NativeCsvError> {
        self.with_session(|session| Ok(session.state()))
    }

    pub fn close(&self) -> Result<(), NativeCsvError> {
        self.with_session(|session| {
            session.close();

            Ok(())
        })
    }
}

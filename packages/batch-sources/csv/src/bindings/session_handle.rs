use std::fs::File;
use std::path::Path;

use std::sync::{Arc, Mutex, TryLockError};

use crate::contracts::{
    CsvChunk, CsvHeaders, CsvReaderOptions, CsvSessionState, CsvSessionStatistics,
};

use crate::streaming::CsvSession;

use super::errors::NativeCsvError;

use super::session_control::{
    NativeControlState, NativeSessionControl, NativeSessionOperationGuard,
};

// ============================================================
// Native session handle
// ============================================================

#[derive(Clone)]
pub struct NativeSessionHandle {
    session: Arc<Mutex<CsvSession<File>>>,

    control: NativeSessionControl,
}

impl NativeSessionHandle {
    // --------------------------------------------------------
    // Initialization
    // --------------------------------------------------------

    pub fn open(path: impl AsRef<Path>, options: CsvReaderOptions) -> Result<Self, NativeCsvError> {
        let session = CsvSession::from_path(path, options).map_err(NativeCsvError::from)?;

        Ok(Self::new(session))
    }

    pub fn new(session: CsvSession<File>) -> Self {
        let cancellation_token = session.cancellation_token();

        let control = NativeSessionControl::new(cancellation_token);

        Self {
            session: Arc::new(Mutex::new(session)),
            control,
        }
    }

    // --------------------------------------------------------
    // Operation acquisition
    // --------------------------------------------------------

    pub fn acquire_operation(&self) -> Result<NativeSessionOperationGuard, NativeCsvError> {
        self.control.acquire_operation()
    }

    pub fn acquire_metadata_operation(
        &self,
    ) -> Result<NativeSessionOperationGuard, NativeCsvError> {
        self.control.acquire_metadata_operation()
    }

    pub fn is_busy(&self) -> bool {
        self.control.is_busy()
    }

    pub fn control_state(&self) -> NativeControlState {
        self.control.state()
    }

    pub fn is_close_requested(&self) -> bool {
        self.control.is_close_requested()
    }

    pub fn is_closed(&self) -> bool {
        self.control.is_closed()
    }

    // --------------------------------------------------------
    // Cancellation
    // --------------------------------------------------------

    pub fn request_cancel(&self) {
        self.control.request_cancel();
    }

    pub fn is_cancellation_requested(&self) -> bool {
        self.control.is_cancellation_requested()
    }

    pub fn cancel(&self) -> Result<(), NativeCsvError> {
        self.request_cancel();

        match self.session.try_lock() {
            Ok(mut session) => {
                session.cancel();

                Ok(())
            }

            Err(TryLockError::WouldBlock) => Ok(()),

            Err(TryLockError::Poisoned(_)) => {
                Err(NativeCsvError::internal("CSV session mutex is poisoned"))
            }
        }
    }

    pub fn complete_cancellation(&self) -> Result<(), NativeCsvError> {
        self.request_cancel();

        let mut session = self
            .session
            .lock()
            .map_err(|_| NativeCsvError::internal("CSV session mutex is poisoned"))?;

        session.cancel();

        Ok(())
    }

    // --------------------------------------------------------
    // Session access
    // --------------------------------------------------------

    fn with_session<T>(
        &self,
        operation: impl FnOnce(&mut CsvSession<File>) -> Result<T, NativeCsvError>,
    ) -> Result<T, NativeCsvError> {
        let mut session = self
            .session
            .lock()
            .map_err(|_| NativeCsvError::internal("CSV session mutex is poisoned"))?;

        if self.control.is_cancellation_requested() {
            session.cancel();
        }

        let result = operation(&mut session);

        if self.control.is_cancellation_requested() {
            session.cancel();
        }

        result
    }

    // --------------------------------------------------------
    // Chunk processing
    // --------------------------------------------------------

    pub fn next_chunk(&self) -> Result<Option<CsvChunk>, NativeCsvError> {
        self.with_session(|session| {
            if self.control.is_close_requested() {
                return Err(NativeCsvError::from(crate::errors::CsvError::SessionClosed));
            }

            session.next_chunk().map_err(NativeCsvError::from)
        })
    }

    // --------------------------------------------------------
    // Session metadata
    // --------------------------------------------------------

    pub fn headers(&self) -> Result<Option<CsvHeaders>, NativeCsvError> {
        self.with_session(|session| Ok(session.header_metadata().cloned()))
    }

    pub fn statistics(&self) -> Result<CsvSessionStatistics, NativeCsvError> {
        self.with_session(|session| Ok(session.statistics().clone()))
    }

    pub fn state(&self) -> Result<CsvSessionState, NativeCsvError> {
        self.with_session(|session| Ok(session.state()))
    }

    // --------------------------------------------------------
    // Close request
    // --------------------------------------------------------

    pub fn request_close(&self) {
        self.control.request_close();
    }

    // --------------------------------------------------------
    // Physical close
    // --------------------------------------------------------

    pub fn complete_close(&self) -> Result<(), NativeCsvError> {
        self.request_close();

        // Never wait for the operation guard.
        // The session mutex protects physical access
        // to the CSV reader.
        let mut session = self
            .session
            .lock()
            .map_err(|_| NativeCsvError::internal("CSV session mutex is poisoned"))?;

        if self.control.is_closed() {
            return Ok(());
        }

        // Release the reader and pending records.
        // Preserve headers and final statistics.
        session.close();

        // Publish Closed while the mutex is still held.
        self.control.confirm_physical_close()?;

        Ok(())
    }

    pub fn close(&self) -> Result<(), NativeCsvError> {
        self.complete_close()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::io::Write;
    use std::sync::mpsc;
    use std::thread;
    use std::time::Duration;

    use tempfile::NamedTempFile;

    fn create_handle() -> (NamedTempFile, NativeSessionHandle) {
        let mut file = NamedTempFile::new().unwrap();

        file.write_all(b"id,name\n1,Alice\n2,Bob\n").unwrap();

        file.flush().unwrap();

        let handle = NativeSessionHandle::open(file.path(), CsvReaderOptions::default()).unwrap();

        (file, handle)
    }

    #[test]
    fn should_request_cancel_without_session_mutex() {
        let (_file, handle) = create_handle();

        let locked = handle.session.lock().unwrap();

        let shared = handle.clone();

        let (sender, receiver) = mpsc::channel();

        let worker = thread::spawn(move || {
            shared.request_cancel();

            sender.send(()).unwrap();
        });

        let result = receiver.recv_timeout(Duration::from_secs(5));

        drop(locked);

        worker.join().unwrap();

        assert!(result.is_ok(), "Cancellation waited for the session mutex");

        assert!(handle.is_cancellation_requested());
    }

    #[test]
    fn should_cancel_without_waiting_for_locked_session() {
        let (_file, handle) = create_handle();

        let locked = handle.session.lock().unwrap();

        let shared = handle.clone();

        let (sender, receiver) = mpsc::channel();

        let worker = thread::spawn(move || {
            let result = shared.cancel();

            sender.send(result).unwrap();
        });

        let result = receiver.recv_timeout(Duration::from_secs(5));

        drop(locked);

        worker.join().unwrap();

        assert!(result.is_ok(), "Cancel waited for the session mutex");

        result.unwrap().unwrap();

        assert!(handle.is_cancellation_requested());

        assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
    }

    #[test]
    fn should_complete_cancellation_after_mutex_release() {
        let (_file, handle) = create_handle();

        let locked = handle.session.lock().unwrap();

        let shared = handle.clone();

        let (started_tx, started_rx) = mpsc::channel();

        let (finished_tx, finished_rx) = mpsc::channel();

        let worker = thread::spawn(move || {
            shared.request_cancel();

            started_tx.send(()).unwrap();

            let result = shared.complete_cancellation();

            finished_tx.send(result).unwrap();
        });

        let started = started_rx.recv_timeout(Duration::from_secs(5));

        let premature_result = finished_rx.try_recv();

        drop(locked);

        let completed_prematurely = premature_result.is_ok();

        let result = match premature_result {
            Ok(result) => Ok(result),

            Err(mpsc::TryRecvError::Empty) => finished_rx.recv_timeout(Duration::from_secs(5)),

            Err(mpsc::TryRecvError::Disconnected) => Err(mpsc::RecvTimeoutError::Disconnected),
        };

        worker.join().unwrap();

        assert!(
            !completed_prematurely,
            "Cancellation completed while the mutex was locked"
        );

        assert!(started.is_ok(), "Cancellation worker did not start");

        assert!(handle.is_cancellation_requested(),);

        result.unwrap().unwrap();

        assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
    }

    #[test]
    fn should_request_close_without_waiting_for_mutex() {
        let (_file, handle) = create_handle();

        let locked = handle.session.lock().unwrap();

        let shared = handle.clone();

        let (sender, receiver) = mpsc::channel();

        let worker = thread::spawn(move || {
            shared.request_close();

            sender.send(()).unwrap();
        });

        let result = receiver.recv_timeout(Duration::from_secs(5));

        drop(locked);

        worker.join().unwrap();

        assert!(result.is_ok(), "Close request waited for the session mutex");

        assert!(handle.is_close_requested());

        assert!(handle.is_cancellation_requested());

        handle.complete_close().unwrap();

        assert!(handle.is_closed());
    }

    #[test]
    fn should_complete_close_after_mutex_release() {
        let (_file, handle) = create_handle();

        let locked = handle.session.lock().unwrap();

        let shared = handle.clone();

        let (started_tx, started_rx) = mpsc::channel();

        let (finished_tx, finished_rx) = mpsc::channel();

        let worker = thread::spawn(move || {
            shared.request_close();

            started_tx.send(()).unwrap();

            let result = shared.complete_close();

            finished_tx.send(result).unwrap();
        });

        let started = started_rx.recv_timeout(Duration::from_secs(5));

        let premature_result = finished_rx.try_recv();

        let completed_prematurely = premature_result.is_ok();

        drop(locked);

        let result = match premature_result {
            Ok(result) => Ok(result),

            Err(mpsc::TryRecvError::Empty) => finished_rx.recv_timeout(Duration::from_secs(5)),

            Err(mpsc::TryRecvError::Disconnected) => Err(mpsc::RecvTimeoutError::Disconnected),
        };

        worker.join().unwrap();

        assert!(started.is_ok());

        assert!(
            !completed_prematurely,
            "Close completed while session mutex was locked"
        );

        result.unwrap().unwrap();

        assert!(handle.is_closed());

        assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);
    }

    #[test]
    fn should_close_file_while_handle_remains_alive() {
        let directory = tempfile::tempdir().unwrap();

        let path = directory.path().join("customers.csv");

        std::fs::write(&path, b"id,name\n1,Alice\n2,Bob\n").unwrap();

        let handle = NativeSessionHandle::open(&path, CsvReaderOptions::default()).unwrap();

        handle.close().unwrap();

        std::fs::remove_file(&path).unwrap();

        assert!(!path.exists());

        assert_eq!(handle.state().unwrap(), CsvSessionState::Closed,);

        assert!(handle.headers().unwrap().is_some());
    }

    #[test]
    fn should_release_file_after_cancellation() {
        let directory = tempfile::tempdir().unwrap();

        let path = directory.path().join("customers.csv");

        std::fs::write(&path, b"id,name\n1,Alice\n2,Bob\n").unwrap();

        let handle = NativeSessionHandle::open(&path, CsvReaderOptions::default()).unwrap();

        handle.complete_cancellation().unwrap();

        std::fs::remove_file(&path).unwrap();

        assert!(!path.exists());

        assert_eq!(handle.state().unwrap(), CsvSessionState::Cancelled,);
    }

    #[test]
    fn should_report_structured_error_for_poisoned_mutex() {
        let (_file, handle) = create_handle();

        let shared = handle.clone();

        let worker = thread::spawn(move || {
            let _locked = shared.session.lock().unwrap();

            panic!("Simulated session mutex poisoning");
        });

        assert!(worker.join().is_err());

        let error = handle.complete_close().unwrap_err();

        assert_eq!(
            error.code,
            crate::bindings::NativeCsvErrorCode::CsvInternalError,
        );

        assert!(handle.is_close_requested());

        assert!(!handle.is_closed());
    }

    #[test]
    fn should_preserve_closed_state_when_guard_is_dropped_after_close() {
        let (_file, handle) = create_handle();

        let operation = handle.acquire_operation().unwrap();

        handle.complete_close().unwrap();

        assert_eq!(handle.control_state(), NativeControlState::ClosedBusy,);

        drop(operation);

        assert_eq!(handle.control_state(), NativeControlState::Closed,);

        assert!(!handle.is_busy());

        assert!(handle.is_closed());
    }
}

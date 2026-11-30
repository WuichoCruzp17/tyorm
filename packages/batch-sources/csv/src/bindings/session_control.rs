use std::sync::{
    Arc,
    atomic::{AtomicU8, Ordering},
};

use crate::streaming::CsvCancellationToken;

use super::errors::NativeCsvError;

// ============================================================
// Native control state
// ============================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum NativeControlState {
    Idle = 0,
    Busy = 1,
    CloseRequested = 2,
    BusyClosing = 3,
    Closing = 4,
    Closed = 5,
    ClosedBusy = 6,
}

impl NativeControlState {
    fn from_raw(value: u8) -> Self {
        match value {
            0 => Self::Idle,
            1 => Self::Busy,
            2 => Self::CloseRequested,
            3 => Self::BusyClosing,
            4 => Self::Closing,
            5 => Self::Closed,
            6 => Self::ClosedBusy,

            _ => unreachable!("Invalid native control state: {value}"),
        }
    }

    pub fn is_busy(self) -> bool {
        matches!(
            self,
            Self::Busy | Self::BusyClosing | Self::Closing | Self::ClosedBusy
        )
    }

    pub fn is_close_requested(self) -> bool {
        matches!(
            self,
            Self::CloseRequested
                | Self::BusyClosing
                | Self::Closing
                | Self::Closed
                | Self::ClosedBusy
        )
    }

    pub fn is_closed(self) -> bool {
        matches!(self, Self::Closed | Self::ClosedBusy)
    }
}

// ============================================================
// Shared control state
// ============================================================

#[derive(Debug)]
struct NativeSessionControlInner {
    state: AtomicU8,

    cancellation_token: CsvCancellationToken,
}

// ============================================================
// Native session controller
// ============================================================

#[derive(Debug, Clone)]
pub struct NativeSessionControl {
    inner: Arc<NativeSessionControlInner>,
}

impl NativeSessionControl {
    // --------------------------------------------------------
    // Initialization
    // --------------------------------------------------------

    pub fn new(cancellation_token: CsvCancellationToken) -> Self {
        Self {
            inner: Arc::new(NativeSessionControlInner {
                state: AtomicU8::new(NativeControlState::Idle as u8),

                cancellation_token,
            }),
        }
    }

    // --------------------------------------------------------
    // State queries
    // --------------------------------------------------------

    pub fn state(&self) -> NativeControlState {
        NativeControlState::from_raw(self.inner.state.load(Ordering::Acquire))
    }

    pub fn is_busy(&self) -> bool {
        self.state().is_busy()
    }

    pub fn is_close_requested(&self) -> bool {
        self.state().is_close_requested()
    }

    pub fn is_closed(&self) -> bool {
        self.state().is_closed()
    }

    pub fn is_cancellation_requested(&self) -> bool {
        self.inner.cancellation_token.is_cancelled()
    }

    // --------------------------------------------------------
    // Cancellation
    // --------------------------------------------------------

    pub fn cancellation_token(&self) -> CsvCancellationToken {
        self.inner.cancellation_token.clone()
    }

    pub fn request_cancel(&self) {
        self.inner.cancellation_token.cancel();
    }

    // --------------------------------------------------------
    // Operation acquisition
    // --------------------------------------------------------

    pub fn acquire_operation(&self) -> Result<NativeSessionOperationGuard, NativeCsvError> {
        match self.inner.state.compare_exchange(
            NativeControlState::Idle as u8,
            NativeControlState::Busy as u8,
            Ordering::AcqRel,
            Ordering::Acquire,
        ) {
            Ok(_) => Ok(NativeSessionOperationGuard {
                control: self.clone(),
            }),

            Err(value) => {
                let state = NativeControlState::from_raw(value);

                if state.is_close_requested() {
                    Err(Self::closed_error())
                } else {
                    Err(NativeCsvError::session_busy())
                }
            }
        }
    }

    // --------------------------------------------------------
    // Close request
    // --------------------------------------------------------

    pub fn request_close(&self) {
        loop {
            let current = self.state();

            let next = match current {
                NativeControlState::Idle => NativeControlState::CloseRequested,

                NativeControlState::Busy => NativeControlState::BusyClosing,

                NativeControlState::CloseRequested
                | NativeControlState::BusyClosing
                | NativeControlState::Closing => {
                    self.request_cancel();

                    return;
                }

                NativeControlState::Closed | NativeControlState::ClosedBusy => {
                    return;
                }
            };

            if self.transition(current, next) {
                self.request_cancel();

                return;
            }
        }
    }

    // --------------------------------------------------------
    // Exclusive close acquisition
    // --------------------------------------------------------

    pub fn try_acquire_close(&self) -> Option<NativeSessionCloseGuard> {
        if self.transition(
            NativeControlState::CloseRequested,
            NativeControlState::Closing,
        ) {
            self.request_cancel();

            Some(NativeSessionCloseGuard {
                control: self.clone(),
                completed: false,
            })
        } else {
            None
        }
    }

    // --------------------------------------------------------
    // Internal transitions
    // --------------------------------------------------------

    fn transition(&self, current: NativeControlState, next: NativeControlState) -> bool {
        self.inner
            .state
            .compare_exchange(
                current as u8,
                next as u8,
                Ordering::AcqRel,
                Ordering::Acquire,
            )
            .is_ok()
    }

    fn release_operation(&self) {
        loop {
            let current = self.state();

            let next = match current {
                NativeControlState::Busy => NativeControlState::Idle,

                NativeControlState::BusyClosing => NativeControlState::CloseRequested,

                NativeControlState::ClosedBusy => NativeControlState::Closed,

                _ => unreachable!("Cannot release operation in state {current:?}"),
            };

            if self.transition(current, next) {
                return;
            }
        }
    }

    pub fn acquire_metadata_operation(
        &self,
    ) -> Result<NativeSessionOperationGuard, NativeCsvError> {
        loop {
            let current = self.state();

            let next = match current {
                NativeControlState::Idle => NativeControlState::Busy,

                NativeControlState::Closed => NativeControlState::ClosedBusy,

                NativeControlState::Busy | NativeControlState::ClosedBusy => {
                    return Err(NativeCsvError::session_busy());
                }

                NativeControlState::CloseRequested
                | NativeControlState::BusyClosing
                | NativeControlState::Closing => {
                    return Err(Self::closed_error());
                }
            };

            if self.transition(current, next) {
                return Ok(NativeSessionOperationGuard {
                    control: self.clone(),
                });
            }
        }
    }

    pub(super) fn confirm_physical_close(&self) -> Result<(), NativeCsvError> {
        loop {
            let current = self.state();

            let next = match current {
                NativeControlState::CloseRequested => NativeControlState::Closed,

                NativeControlState::BusyClosing => NativeControlState::ClosedBusy,

                NativeControlState::Closed | NativeControlState::ClosedBusy => {
                    return Ok(());
                }

                _ => {
                    return Err(NativeCsvError::internal(format!(
                        "Cannot confirm physical close \
                             in state {current:?}"
                    )));
                }
            };

            if self.transition(current, next) {
                return Ok(());
            }
        }
    }

    fn complete_close(&self) {
        let transitioned = self.transition(NativeControlState::Closing, NativeControlState::Closed);

        assert!(transitioned, "Cannot complete close outside Closing state");
    }

    fn abandon_close(&self) {
        let transitioned = self.transition(
            NativeControlState::Closing,
            NativeControlState::CloseRequested,
        );

        assert!(transitioned, "Cannot abandon close outside Closing state");
    }

    fn closed_error() -> NativeCsvError {
        NativeCsvError::from(crate::errors::CsvError::SessionClosed)
    }
}

// ============================================================
// Exclusive operation guard
// ============================================================

#[derive(Debug)]
#[must_use = "Dropping the guard releases the operation"]
pub struct NativeSessionOperationGuard {
    control: NativeSessionControl,
}

impl Drop for NativeSessionOperationGuard {
    fn drop(&mut self) {
        self.control.release_operation();
    }
}

// ============================================================
// Exclusive close guard
// ============================================================

#[derive(Debug)]
#[must_use = "The close guard must be completed or released"]
pub struct NativeSessionCloseGuard {
    control: NativeSessionControl,

    completed: bool,
}

impl NativeSessionCloseGuard {
    pub fn complete(mut self) {
        self.control.complete_close();

        self.completed = true;
    }
}

impl Drop for NativeSessionCloseGuard {
    fn drop(&mut self) {
        if !self.completed {
            self.control.abandon_close();
        }
    }
}

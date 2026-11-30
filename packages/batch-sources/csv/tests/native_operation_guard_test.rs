use std::sync::{
    Arc, Barrier,
    atomic::{AtomicBool, Ordering},
};

use std::thread;

use tyorm_batch_csv::bindings::{NativeCsvErrorCode, operation_guard::NativeOperationGuard};

#[test]
fn should_acquire_operation() {
    let busy = Arc::new(AtomicBool::new(false));

    let _guard = NativeOperationGuard::acquire(busy.clone()).unwrap();

    assert!(busy.load(Ordering::Acquire));
}

#[test]
fn should_reject_concurrent_operation() {
    let busy = Arc::new(AtomicBool::new(false));

    let _guard = NativeOperationGuard::acquire(busy.clone()).unwrap();

    let error = NativeOperationGuard::acquire(busy.clone()).unwrap_err();

    assert_eq!(error.code, NativeCsvErrorCode::CsvSessionBusy,);
}

#[test]
fn should_release_operation_on_drop() {
    let busy = Arc::new(AtomicBool::new(false));

    let guard = NativeOperationGuard::acquire(busy.clone()).unwrap();

    drop(guard);

    assert!(!busy.load(Ordering::Acquire));
}

#[test]
fn should_allow_operation_after_release() {
    let busy = Arc::new(AtomicBool::new(false));

    let first = NativeOperationGuard::acquire(busy.clone()).unwrap();

    drop(first);

    let second = NativeOperationGuard::acquire(busy.clone());

    assert!(second.is_ok());
}

#[test]
fn should_release_operation_on_scope_exit() {
    let busy = Arc::new(AtomicBool::new(false));

    {
        let _guard = NativeOperationGuard::acquire(busy.clone()).unwrap();

        assert!(busy.load(Ordering::Acquire));
    }

    assert!(!busy.load(Ordering::Acquire));
}

#[test]
fn should_not_release_existing_operation_on_rejection() {
    let busy = Arc::new(AtomicBool::new(false));

    let _guard = NativeOperationGuard::acquire(busy.clone()).unwrap();

    let result = NativeOperationGuard::acquire(busy.clone());

    assert!(result.is_err());

    assert!(busy.load(Ordering::Acquire));
}

#[test]
fn should_release_operation_after_unwind() {
    let busy = Arc::new(AtomicBool::new(false));

    let shared = busy.clone();

    let result = std::panic::catch_unwind(move || {
        let _guard = NativeOperationGuard::acquire(shared).unwrap();

        panic!("Simulated operation failure");
    });

    assert!(result.is_err());

    assert!(!busy.load(Ordering::Acquire));
}

#[test]
fn should_allow_only_one_operation_across_threads() {
    const THREAD_COUNT: usize = 8;

    let busy = Arc::new(AtomicBool::new(false));

    let start_barrier = Arc::new(Barrier::new(THREAD_COUNT));

    let finish_barrier = Arc::new(Barrier::new(THREAD_COUNT));

    let mut threads = Vec::new();

    for _ in 0..THREAD_COUNT {
        let busy = busy.clone();

        let start_barrier = start_barrier.clone();

        let finish_barrier = finish_barrier.clone();

        threads.push(thread::spawn(move || {
            start_barrier.wait();

            let operation = NativeOperationGuard::acquire(busy);

            let acquired = operation.is_ok();

            // Keep the successful guard alive until
            // all threads have attempted acquisition.
            finish_barrier.wait();

            drop(operation);

            acquired
        }));
    }

    let acquired_count = threads
        .into_iter()
        .map(|handle| handle.join().unwrap())
        .filter(|acquired| *acquired)
        .count();

    assert_eq!(acquired_count, 1);

    assert!(!busy.load(Ordering::Acquire));
}

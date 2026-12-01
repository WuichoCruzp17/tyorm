pub mod config;
pub mod engine;
pub mod rules;

pub use config::{BatchConfig, BatchExecutionPolicy};
pub use engine::{BatchEngine, BatchEngineError, BatchExecutionReport, BatchNextWork};
pub use rules::{BatchAction, BatchRule, BatchRuleCondition, BatchRuleOperator};

pub mod bindings;

#[napi_derive::napi]
pub fn batch_version() -> String {
    env!("CARGO_PKG_VERSION").to_owned()
}

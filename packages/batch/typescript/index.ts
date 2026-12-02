export { executeBatch } from './batch-job.js';
export type { BatchJobOptions } from './contracts/batch-job-options.contract.js';
export type {
    BatchExecutionPolicy,
    BatchRule,
    BatchRuleCondition,
} from './contracts/batch-rule.contract.js';
export {
    BatchConfigurationError,
    BatchProtocolError,
    BatchSourceError,
} from './errors/batch-errors.js';

export { batchNativeAllocatedBytes } from './native/native-batch-session.js';

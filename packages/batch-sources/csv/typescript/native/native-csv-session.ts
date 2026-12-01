
import { createRequire } from 'node:module';
import type {
    NativeCsvSession as NativeCsvSessionType,
} from '../../index.js';

export type {
    NativeCsvReaderOptions,
    NativeCsvPosition,
    NativeCsvAnomaly,
    NativeCsvRecord,
    NativeCsvChunk,
    NativeCsvHeaders,
    NativeCsvSessionStatistics,
} from '../../index.js';

type NativeCsvBinding = {
    NativeCsvSession: typeof NativeCsvSessionType;
};

const requireFromPackage = createRequire(import.meta.url);

const nativeBinding: NativeCsvBinding =
    requireFromPackage('../../index.js');

export const NativeCsvSession =
    nativeBinding.NativeCsvSession;

export type NativeCsvSessionInstance =
    InstanceType<typeof NativeCsvSession>;

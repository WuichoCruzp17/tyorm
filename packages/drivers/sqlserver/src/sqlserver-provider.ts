import type { DriverProvider } from '@tyorm-project/core';
import { SqlServerDriver } from './driver/sqlserver-driver';
import { SqlServerSelectCompiler } from './query/compiler';

export const sqlServerProvider: DriverProvider = () => ({
    driver: new SqlServerDriver(),
    compiler: new SqlServerSelectCompiler()
});

import type { DatabaseConnection } from '@tyorm/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { SqlServerDriver } from '../src/driver/sqlserver-driver';

const driver = new SqlServerDriver();
let connection: DatabaseConnection | undefined;

beforeAll(async () => {
    const database = process.env.SQLSERVER_TEST_DATABASE;
    const username = process.env.SQLSERVER_TEST_USER;
    const password = process.env.SQLSERVER_TEST_PASSWORD;

    if (!database || !username || password === undefined) {
        throw new Error('SQL Server integration connection settings are incomplete.');
    }

    await driver.connect({
        type: 'sqlserver',
        host: process.env.SQLSERVER_TEST_HOST || '127.0.0.1',
        port: Number(process.env.SQLSERVER_TEST_PORT ?? 1433),
        database,
        username,
        password
    });
    connection = await driver.acquireConnection();
});

afterAll(async () => {
    if (connection) await connection.release();
    await driver.disconnect();
});

it('executes a parameterized read against the isolated test database', async () => {
    if (!connection) throw new Error('SQL Server integration connection was not initialized.');

    const result = await connection.execute({
        sql: 'SELECT DB_NAME() AS database_name WHERE DB_NAME() = @p0',
        parameters: ['tyorm_test']
    });

    expect(result.rows).toEqual([{ database_name: 'tyorm_test' }]);
});

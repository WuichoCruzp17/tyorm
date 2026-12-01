import type { DatabaseConnection } from '@tyorm/core';
import {
    Column,
    DataSource,
    Entity,
    JoinColumn,
    ManyToOne,
    PrimaryKey,
    column,
    eq,
    param,
    type SelectQuery
} from '@tyorm/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { SqlServerDriver } from '../src/driver/sqlserver-driver';
import { sqlServerProvider } from '../src/sqlserver-provider';

@Entity({ schema: 'sys', name: 'all_objects' })
class SqlServerObject {
    @PrimaryKey({ type: 'integer', name: 'object_id' })
    objectId!: number;

    @Column({ type: 'string', name: 'name' })
    name!: string;

    @ManyToOne(() => SqlServerSchema)
    @JoinColumn({ name: 'schema_id', referencedColumnName: 'schema_id' })
    schema!: SqlServerSchema;
}

@Entity({ schema: 'sys', name: 'schemas' })
class SqlServerSchema {
    @PrimaryKey({ type: 'integer', name: 'schema_id' })
    schemaId!: number;

    @Column({ type: 'string', name: 'name' })
    name!: string;
}

const driver = new SqlServerDriver();
let connection: DatabaseConnection | undefined;

function testConnectionConfig() {
    const database = process.env.SQLSERVER_TEST_DATABASE;
    const username = process.env.SQLSERVER_TEST_USER || process.env.SQLSERVER_USER;
    const password = process.env.SQLSERVER_TEST_PASSWORD ?? process.env.SQLSERVER_PASSWORD;

    if (!database || !username || password === undefined) {
        throw new Error('SQL Server integration connection settings are incomplete.');
    }

    return {
        type: 'sqlserver',
        host: process.env.SQLSERVER_TEST_HOST || '127.0.0.1',
        port: Number(process.env.SQLSERVER_TEST_PORT ?? 1433),
        database,
        username,
        password
    } as const;
}

beforeAll(async () => {
    await driver.connect(testConnectionConfig());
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

it('executes a parameterized SELECT with a relation JOIN through DataSource', async () => {
    const dataSource = await DataSource.connect({
        ...testConnectionConfig(),
        entities: [SqlServerObject, SqlServerSchema],
        providers: { sqlserver: sqlServerProvider }
    });

    try {
        const query: SelectQuery = {
            kind: 'select',
            from: { entity: SqlServerObject, alias: 'o' },
            selections: [
                { expression: column('o', 'name'), alias: 'objectName' },
                { expression: column('s', 'name'), alias: 'schemaName' }
            ],
            joins: [{
                kind: 'join',
                type: 'inner',
                sourceAlias: 'o',
                relation: 'schema',
                alias: 's'
            }],
            where: {
                kind: 'logical',
                operator: 'and',
                predicates: [
                    eq(column('o', 'name'), param('objectName')),
                    eq(column('s', 'name'), param('schemaName'))
                ]
            },
            orderBy: [{ expression: column('o', 'objectId'), direction: 'asc' }],
            distinct: false,
            limit: 1
        };

        const result = await dataSource.execute(query, {
            objectName: 'tables',
            schemaName: 'sys'
        });

        expect(result.rows).toEqual([{ objectName: 'tables', schemaName: 'sys' }]);
    } finally {
        await dataSource.close();
    }
});

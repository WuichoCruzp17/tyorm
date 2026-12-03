import type { DatabaseConnection, DriverConfig } from '@tyorm-project/core';
import {
    Column,
    DataSource,
    Entity,
    JoinColumn,
    JoinTable,
    ManyToMany,
    ManyToOne,
    OneToMany,
    OneToOne,
    PrimaryKey,
    avg,
    column,
    eq,
    param,
    sum,
    type SelectQuery
} from '@tyorm-project/core';
import { randomUUID } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { SqlServerDriver } from '../src/driver/sqlserver-driver';
import { sqlServerProvider } from '../src/sqlserver-provider';
import { SqlServerSelectCompiler } from '../src/query/compiler';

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

    @ManyToOne(() => SqlServerPrincipal)
    @JoinColumn({ name: 'principal_id', referencedColumnName: 'principal_id' })
    owner!: SqlServerPrincipal;

    @OneToMany(() => SqlServerObject, 'schema')
    objects!: SqlServerObject[];
}

@Entity({ schema: 'sys', name: 'database_principals' })
class SqlServerPrincipal {
    @PrimaryKey({ type: 'integer', name: 'principal_id' })
    principalId!: number;

    @Column({ type: 'string', name: 'name' })
    name!: string;

    @ManyToMany(() => SqlServerPrincipal)
    @JoinTable({
        name: 'database_role_members',
        schema: 'sys',
        joinColumns: [{ name: 'role_principal_id', referencedColumnName: 'principal_id' }],
        inverseJoinColumns: [{ name: 'member_principal_id', referencedColumnName: 'principal_id' }]
    })
    members!: SqlServerPrincipal[];
}

@Entity({ schema: 'sys', name: 'indexes' })
class SqlServerIndex {
    @PrimaryKey({ type: 'integer', name: 'object_id' })
    objectId!: number;

    @PrimaryKey({ type: 'integer', name: 'index_id' })
    indexId!: number;

    @Column({ type: 'string', name: 'name', nullable: true })
    name!: string | null;
}

@Entity({ schema: 'sys', name: 'index_columns' })
class SqlServerIndexColumn {
    @PrimaryKey({ type: 'integer', name: 'column_id' })
    columnId!: number;

    @ManyToOne(() => SqlServerIndex)
    @JoinColumn([
        { name: 'object_id', referencedColumnName: 'object_id' },
        { name: 'index_id', referencedColumnName: 'index_id' }
    ])
    index!: SqlServerIndex;
}

const generatedTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_generated`;
const assignedTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_assigned`;
const generatedCheckConstraintName = `CK_tyorm_${randomUUID().replaceAll('-', '')}_label`;
const persistentTestSchema = 'tyorm_tests';
const persistentTriggerTableName = `tyorm_trigger_${randomUUID().replaceAll('-', '')}`;
const persistentAuditTableName = `tyorm_audit_${randomUUID().replaceAll('-', '')}`;
const persistentTriggerName = `tyorm_trigger_${randomUUID().replaceAll('-', '')}`;
const persistentConcurrencyTableName = `tyorm_concurrency_${randomUUID().replaceAll('-', '')}`;
const persistentValuesTableName = `tyorm_values_${randomUUID().replaceAll('-', '')}`;
const typedValuesTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_typed_values`;
const oneToOneAccountsTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_accounts`;
const oneToOneProfilesTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_profiles`;
const relationUsersTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_users`;
const relationRolesTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_roles`;
const relationMembershipsTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_memberships`;
const compositeSourcesTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_sources`;
const compositeTargetsTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_targets`;

@Entity({ name: generatedTableName })
class GeneratedMutationRow {
    @PrimaryKey({ type: 'integer', name: 'id', generation: 'increment' })
    id!: number;

    @Column({ type: 'string', name: 'label' })
    label!: string;
}

@Entity({ name: assignedTableName })
class AssignedMutationRow {
    @PrimaryKey({ type: 'integer', name: 'tenant_id' })
    tenantId!: number;

    @PrimaryKey({ type: 'string', name: 'row_key' })
    key!: string;

    @Column({ type: 'string', name: 'label', nullable: true })
    label!: string | null;
}

@Entity({ schema: persistentTestSchema, name: persistentTriggerTableName })
class PersistentTriggerRow {
    @PrimaryKey({ type: 'integer', name: 'id' })
    id!: number;

    @Column({ type: 'string', name: 'label' })
    label!: string;
}

@Entity({ schema: persistentTestSchema, name: persistentConcurrencyTableName })
class PersistentConcurrencyRow {
    @PrimaryKey({ type: 'integer', name: 'id' })
    id!: number;

    @Column({ type: 'string', name: 'label' })
    label!: string;
}

@Entity({ schema: persistentTestSchema, name: persistentValuesTableName })
class PersistentValuesRow {
    @PrimaryKey({ type: 'integer', name: 'id' })
    id!: number;

    @Column({ type: 'decimal', name: 'amount', precision: 18, scale: 4 })
    amount!: string;

    @Column({ type: 'decimal', name: 'precise_amount', precision: 38, scale: 18 })
    preciseAmount!: string;

    @Column({ type: 'string', name: 'optional_text', nullable: true })
    optionalText!: string | null;

    @Column({ type: 'string', name: 'default_text', default: 'from-metadata' })
    defaultText!: string;
}

@Entity({ name: typedValuesTableName })
class SqlServerTypedValueRow {
    @PrimaryKey({ type: 'integer', name: 'id' })
    id!: number;

    @Column({ type: 'bigint', name: 'big_value' })
    bigValue!: string;

    @Column({ type: 'date', name: 'date_value' })
    dateValue!: Date;

    @Column({ type: 'datetime', name: 'datetime_value' })
    datetimeValue!: Date;

    @Column({ type: 'boolean', name: 'enabled' })
    enabled!: boolean;

    @Column({ type: 'uuid', name: 'correlation_id' })
    correlationId!: string;

    @Column({ type: 'date', name: 'optional_date', nullable: true })
    optionalDate!: Date | null;
}

@Entity({ name: oneToOneAccountsTableName })
class SqlServerOneToOneAccount {
    @PrimaryKey({ type: 'integer', name: 'account_id' })
    accountId!: number;

    @OneToOne(() => SqlServerOneToOneProfile, 'account')
    @JoinColumn({ name: 'profile_id', referencedColumnName: 'profile_id' })
    profile!: SqlServerOneToOneProfile;
}

@Entity({ name: oneToOneProfilesTableName })
class SqlServerOneToOneProfile {
    @PrimaryKey({ type: 'integer', name: 'profile_id' })
    profileId!: number;

    @Column({ type: 'string', name: 'display_name' })
    displayName!: string;

    @OneToOne(() => SqlServerOneToOneAccount, 'profile')
    account!: SqlServerOneToOneAccount;
}

@Entity({ name: relationUsersTableName })
class SqlServerRelationUser {
    @PrimaryKey({ type: 'integer', name: 'user_id' })
    userId!: number;

    @Column({ type: 'string', name: 'user_name' })
    userName!: string;

    @ManyToMany(() => SqlServerRelationRole, 'users')
    @JoinTable({
        name: relationMembershipsTableName,
        joinColumns: [{ name: 'user_id', referencedColumnName: 'user_id' }],
        inverseJoinColumns: [{ name: 'role_id', referencedColumnName: 'role_id' }]
    })
    roles!: SqlServerRelationRole[];
}

@Entity({ name: relationRolesTableName })
class SqlServerRelationRole {
    @PrimaryKey({ type: 'integer', name: 'role_id' })
    roleId!: number;

    @Column({ type: 'string', name: 'role_name' })
    roleName!: string;

    @ManyToMany(() => SqlServerRelationUser, 'roles')
    users!: SqlServerRelationUser[];
}

@Entity({ name: compositeTargetsTableName })
class SqlServerCompositeTarget {
    @PrimaryKey({ type: 'integer', name: 'region_id' })
    regionId!: number;

    @PrimaryKey({ type: 'integer', name: 'target_id' })
    targetId!: number;

    @Column({ type: 'string', name: 'target_name' })
    targetName!: string;

    @OneToMany(() => SqlServerCompositeSource, 'target')
    sources!: SqlServerCompositeSource[];
}

@Entity({ name: compositeSourcesTableName })
class SqlServerCompositeSource {
    @PrimaryKey({ type: 'integer', name: 'source_id' })
    sourceId!: number;

    @ManyToOne(() => SqlServerCompositeTarget, 'sources')
    @JoinColumn([
        { name: 'target_region_id', referencedColumnName: 'region_id' },
        { name: 'target_id', referencedColumnName: 'target_id' }
    ])
    target!: SqlServerCompositeTarget;
}

class TemporaryTableSqlServerDriver extends SqlServerDriver {
    override async connect(config: DriverConfig): Promise<void> {
        await super.connect({ ...config, pool: { min: 0, max: 1 } });
        const connection = await this.acquireConnection();
        try {
            await connection.execute({
                sql: `CREATE TABLE [${generatedTableName}] (` +
                    'id int IDENTITY(1, 1) NOT NULL PRIMARY KEY, label nvarchar(200) NOT NULL, ' +
                    `CONSTRAINT [${generatedCheckConstraintName}] CHECK (label <> N'blocked'))`
            });
            await connection.execute({
                sql: `CREATE TABLE [${assignedTableName}] (` +
                    'tenant_id int NOT NULL, row_key nvarchar(100) NOT NULL, label nvarchar(100) NULL, ' +
                    'PRIMARY KEY (tenant_id, row_key))'
            });
        } finally {
            await connection.release();
        }
    }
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

it('enforces pool acquisition limits and recovers when the connection is released', async () => {
    const limitedDriver = new SqlServerDriver();
    let holder: DatabaseConnection | undefined;
    let waiter: DatabaseConnection | undefined;

    try {
        await limitedDriver.connect({
            ...testConnectionConfig(),
            pool: { min: 0, max: 1, acquireTimeoutMs: 500, idleTimeoutMs: 60_000 }
        });
        holder = await limitedDriver.acquireConnection();
        waiter = await limitedDriver.acquireConnection();
        await holder.beginTransaction();

        const startedAt = Date.now();
        const acquisitionError = await waiter.execute({ sql: 'SELECT 1 AS [unreachable]' })
            .then(() => undefined, error => error);

        expect(acquisitionError).toBeInstanceOf(Error);
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(350);
        expect(Date.now() - startedAt).toBeLessThan(5000);

        await holder.rollback();
        const recovered = await waiter.execute({ sql: 'SELECT 1 AS [recovered]' });
        expect(recovered.rows).toEqual([{ recovered: 1 }]);
    } finally {
        if (holder) await holder.release();
        if (waiter) await waiter.release();
        await limitedDriver.disconnect();
    }
});

it('retires idle connections but preserves transaction-held connections', async () => {
    const idleDriver = new SqlServerDriver();
    let idleConnection: DatabaseConnection | undefined;

    try {
        await idleDriver.connect({
            ...testConnectionConfig(),
            pool: { min: 0, max: 1, acquireTimeoutMs: 5000, idleTimeoutMs: 1500 }
        });
        idleConnection = await idleDriver.acquireConnection();

        const first = await idleConnection.execute<{ session_id: number; login_time: string }>({
            sql: 'SELECT @@SPID AS [session_id], ' +
                'CONVERT(varchar(33), login_time, 126) AS [login_time] ' +
                'FROM sys.dm_exec_sessions WHERE session_id = @@SPID'
        });
        await new Promise<void>(resolve => setTimeout(resolve, 3500));
        const afterIdle = await idleConnection.execute<{ session_id: number; login_time: string }>({
            sql: 'SELECT @@SPID AS [session_id], ' +
                'CONVERT(varchar(33), login_time, 126) AS [login_time] ' +
                'FROM sys.dm_exec_sessions WHERE session_id = @@SPID'
        });

        expect(first.rows[0]?.session_id).toBeDefined();
        expect(afterIdle.rows[0]?.session_id).toBeDefined();
        expect(afterIdle.rows[0]?.login_time).not.toBe(first.rows[0]?.login_time);

        await idleConnection.beginTransaction();
        const held = await idleConnection.execute<{ login_time: string }>({
            sql: 'SELECT CONVERT(varchar(33), login_time, 126) AS [login_time] ' +
                'FROM sys.dm_exec_sessions WHERE session_id = @@SPID'
        });
        await new Promise<void>(resolve => setTimeout(resolve, 3500));
        const stillHeld = await idleConnection.execute<{ login_time: string }>({
            sql: 'SELECT CONVERT(varchar(33), login_time, 126) AS [login_time] ' +
                'FROM sys.dm_exec_sessions WHERE session_id = @@SPID'
        });

        expect(stillHeld.rows[0]?.login_time).toBe(held.rows[0]?.login_time);
        await idleConnection.commit();
    } finally {
        if (idleConnection) await idleConnection.release();
        await idleDriver.disconnect();
    }
}, 15_000);

it('applies request timeout independently and keeps the pool usable after cancellation', async () => {
    const timeoutDriver = new SqlServerDriver();
    let timeoutConnection: DatabaseConnection | undefined;

    try {
        await timeoutDriver.connect({
            ...testConnectionConfig(),
            driverOptions: { requestTimeoutMs: 750 },
            pool: { min: 0, max: 1, acquireTimeoutMs: 5000 }
        });
        timeoutConnection = await timeoutDriver.acquireConnection();

        const startedAt = Date.now();
        const requestError = await timeoutConnection.execute({
            sql: "WAITFOR DELAY '00:00:03'; SELECT 1 AS [unreachable]"
        }).then(() => undefined, error => error);

        expect(requestError).toBeInstanceOf(Error);
        expect(String(requestError)).toMatch(/timeout/i);
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(600);
        expect(Date.now() - startedAt).toBeLessThan(2500);

        const recovered = await timeoutConnection.execute({ sql: 'SELECT 1 AS [recovered]' });
        expect(recovered.rows).toEqual([{ recovered: 1 }]);
    } finally {
        if (timeoutConnection) await timeoutConnection.release();
        await timeoutDriver.disconnect();
    }
});

it('enforces the connection timeout during a stalled local handshake', async () => {
    const sockets: Socket[] = [];
    const server = createServer(socket => sockets.push(socket));
    const timeoutDriver = new SqlServerDriver();

    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            server.off('error', reject);
            resolve();
        });
    });

    try {
        const address = server.address();
        if (!address || typeof address === 'string') {
            throw new Error('The local timeout test server did not bind to a TCP port.');
        }

        const startedAt = Date.now();
        const connectionError = await timeoutDriver.connect({
            ...testConnectionConfig(),
            host: '127.0.0.1',
            port: address.port,
            driverOptions: {
                encrypt: false,
                connectionTimeoutMs: 500,
                requestTimeoutMs: 5000
            }
        }).then(() => undefined, error => error);

        expect(connectionError).toBeInstanceOf(Error);
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(350);
        expect(Date.now() - startedAt).toBeLessThan(5000);
    } finally {
        for (const socket of sockets) socket.destroy();
        await new Promise<void>((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
        await timeoutDriver.disconnect();
    }
});

it('waits for a running read before closing the pool', async () => {
    const closingDriver = new SqlServerDriver();
    let closingConnection: DatabaseConnection | undefined;

    try {
        await closingDriver.connect({
            ...testConnectionConfig(),
            driverOptions: { requestTimeoutMs: 5000 },
            pool: { min: 1, max: 1 }
        });
        closingConnection = await closingDriver.acquireConnection();

        const pendingRead = closingConnection.execute({
            sql: "WAITFOR DELAY '00:00:01'; SELECT 1 AS [completed]"
        });
        await new Promise<void>(resolve => setTimeout(resolve, 300));
        const closing = closingDriver.disconnect();

        const result = await pendingRead;
        expect(result.rows).toEqual([{ completed: 1 }]);
        await closing;
    } finally {
        if (closingConnection) await closingConnection.release();
        await closingDriver.disconnect();
    }
});

it('executes a parameterized SELECT with a relation JOIN through DataSource', async () => {
    const dataSource = await DataSource.connect({
        ...testConnectionConfig(),
        entities: [SqlServerObject, SqlServerSchema, SqlServerPrincipal],
        providers: { sqlserver: sqlServerProvider }
    });

    try {
        const query: SelectQuery = {
            kind: 'select',
            from: { entity: SqlServerObject, alias: 'o' },
            selections: [
                { expression: column('o', 'name'), alias: 'objectName' },
                { expression: column('s', 'name'), alias: 'schemaName' },
                { expression: column('p', 'name'), alias: 'ownerName' }
            ],
            joins: [{
                kind: 'join',
                type: 'inner',
                sourceAlias: 'o',
                relation: 'schema',
                alias: 's'
            }, {
                kind: 'join',
                type: 'inner',
                sourceAlias: 's',
                relation: 'owner',
                alias: 'p'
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

        expect(result.rows).toHaveLength(1);
        expect(result.rows[0]).toMatchObject({
            objectName: 'tables',
            schemaName: 'sys'
        });
        expect(typeof result.rows[0]?.ownerName).toBe('string');
    } finally {
        await dataSource.close();
    }
});

it('preserves schemas without an ON-filter match through an inverse LEFT JOIN', async () => {
    const dataSource = await DataSource.connect({
        ...testConnectionConfig(),
        entities: [SqlServerObject, SqlServerSchema, SqlServerPrincipal],
        providers: { sqlserver: sqlServerProvider }
    });

    try {
        const query: SelectQuery = {
            kind: 'select',
            from: { entity: SqlServerSchema, alias: 's' },
            selections: [
                { expression: column('s', 'name'), alias: 'schemaName' },
                { expression: column('o', 'name'), alias: 'objectName' }
            ],
            joins: [{
                kind: 'join',
                type: 'left',
                sourceAlias: 's',
                relation: 'objects',
                alias: 'o',
                on: eq(column('o', 'name'), param('objectName'))
            }],
            where: eq(column('s', 'name'), param('schemaName')),
            orderBy: [],
            distinct: false,
            limit: 1
        };

        const result = await dataSource.execute(query, {
            objectName: '__tyorm_no_matching_object__',
            schemaName: 'sys'
        });

        expect(result.rows).toEqual([{ schemaName: 'sys', objectName: null }]);
    } finally {
        await dataSource.close();
    }
});

it('executes a LEFT ManyToMany join against database role membership', async () => {
    const dataSource = await DataSource.connect({
        ...testConnectionConfig(),
        entities: [SqlServerPrincipal],
        providers: { sqlserver: sqlServerProvider }
    });

    try {
        const query: SelectQuery = {
            kind: 'select',
            from: { entity: SqlServerPrincipal, alias: 'r' },
            selections: [
                { expression: column('r', 'name'), alias: 'roleName' },
                { expression: column('m', 'name'), alias: 'memberName' }
            ],
            joins: [{
                kind: 'join',
                type: 'left',
                sourceAlias: 'r',
                relation: 'members',
                alias: 'm',
                on: eq(column('m', 'name'), param('memberName'))
            }],
            where: eq(column('r', 'name'), param('roleName')),
            orderBy: [{ expression: column('r', 'principalId'), direction: 'asc' }],
            distinct: false,
            limit: 1
        };

        const result = await dataSource.execute(query, {
            roleName: 'public',
            memberName: '__tyorm_no_matching_principal__'
        });

        expect(result.rows).toEqual([{ roleName: 'public', memberName: null }]);
    } finally {
        await dataSource.close();
    }
});

it('executes a composite-key relation join against SQL Server index catalogs', async () => {
    const dataSource = await DataSource.connect({
        ...testConnectionConfig(),
        entities: [SqlServerIndexColumn, SqlServerIndex],
        providers: { sqlserver: sqlServerProvider }
    });

    try {
        const query: SelectQuery = {
            kind: 'select',
            from: { entity: SqlServerIndexColumn, alias: 'c' },
            selections: [
                { expression: column('c', 'columnId'), alias: 'columnId' },
                { expression: column('i', 'objectId'), alias: 'objectId' },
                { expression: column('i', 'indexId'), alias: 'indexId' },
                { expression: column('i', 'name'), alias: 'indexName' }
            ],
            joins: [{
                kind: 'join',
                type: 'inner',
                sourceAlias: 'c',
                relation: 'index',
                alias: 'i',
                on: eq(column('i', 'indexId'), param('indexId'))
            }],
            orderBy: [{ expression: column('c', 'columnId'), direction: 'asc' }],
            distinct: false,
            limit: 1
        };

        const result = await dataSource.execute(query, { indexId: 1 });

        expect(result.rows.length).toBeLessThanOrEqual(1);
        expect(result.rows.every(row =>
            typeof row.columnId === 'number' &&
            typeof row.objectId === 'number' &&
            row.indexId === 1 &&
            (typeof row.indexName === 'string' || row.indexName === null)
        )).toBe(true);
    } finally {
        await dataSource.close();
    }
});

it('executes temporary procedures with IN, OUT, INOUT, result sets, commit, and rollback', async () => {
    const procedureName = `#tyorm_${randomUUID().replaceAll('-', '')}_procedure`;
    const resultTableName = `##tyorm_${randomUUID().replaceAll('-', '')}_procedure_rows`;
    const procedureDriver = new SqlServerDriver();
    const dataSource = await DataSource.connect({
        ...testConnectionConfig(),
        pool: { min: 0, max: 1 },
        entities: [],
        providers: {
            sqlserver: () => ({
                driver: procedureDriver,
                compiler: new SqlServerSelectCompiler()
            })
        }
    });

    try {
        const setupConnection = await procedureDriver.acquireConnection();
        try {
            await setupConnection.execute({
                sql: `CREATE TABLE [${resultTableName}] (value int NOT NULL)`
            });
            await setupConnection.execute({
                sql: `CREATE PROCEDURE [${procedureName}] ` +
                    '@input int, @output int OUTPUT, @inout int OUTPUT, ' +
                    '@precise_amount decimal(38, 18) OUTPUT, ' +
                    '@precise_inout decimal(38, 18) OUTPUT AS BEGIN ' +
                    "SET NOCOUNT ON; IF @input < 0 THROW 51000, 'synthetic procedure failure', 1; " +
                    'SET @output = @input + 1; ' +
                    'SET @inout = @inout + @input; ' +
                    "SET @precise_amount = CONVERT(decimal(38, 18), " +
                    "'12345678901234567890.123456789012345678'); " +
                    "SET @precise_inout = @precise_inout + CONVERT(decimal(38, 18), " +
                    "'0.000000000000000001'); " +
                    'SET NOCOUNT OFF; ' +
                    `INSERT INTO [${resultTableName}] (value) VALUES (@input); ` +
                    'SET NOCOUNT ON; ' +
                    'SELECT @input AS input_value; ' +
                    `SELECT COUNT(*) AS row_count FROM [${resultTableName}]; END`
            });
        } finally {
            await setupConnection.release();
        }

        const executeProcedure = (input: number) => dataSource.executeProcedure({
            name: procedureName,
            args: [
                input,
                { mode: 'out', type: { type: 'integer' } },
                { mode: 'inout', value: 2, type: { type: 'integer' } },
                { mode: 'out', type: { type: 'decimal', precision: 38, scale: 18 } },
                {
                    mode: 'inout',
                    value: '12345678901234567890.123456789012345678',
                    type: { type: 'decimal', precision: 38, scale: 18 }
                }
            ]
        });
        const expectProcedureResult = (
            result: Awaited<ReturnType<typeof executeProcedure>>,
            input: number,
            rowCount: number
        ) => {
            expect(result.rows).toEqual([{ input_value: input }]);
            expect(result.affectedRows).toBe(1);
            expect(result.resultSets).toEqual([
                [{ input_value: input }],
                [{ row_count: rowCount }]
            ]);
            expect(result.outputParameters).toEqual([
                undefined,
                input + 1,
                input + 2,
                '12345678901234567890.123456789012345678',
                '12345678901234567890.123456789012345679'
            ]);
        };

        await expect(executeProcedure(-1)).rejects.toMatchObject({ number: 51000 });
        await expect(dataSource.transaction(scope => scope.executeProcedure({
            name: procedureName,
            args: [
                -2,
                { mode: 'out', type: { type: 'integer' } },
                { mode: 'inout', value: 2, type: { type: 'integer' } },
                { mode: 'out', type: { type: 'decimal', precision: 38, scale: 18 } },
                {
                    mode: 'inout',
                    value: '12345678901234567890.123456789012345678',
                    type: { type: 'decimal', precision: 38, scale: 18 }
                }
            ]
        }))).rejects.toMatchObject({
            errors: expect.arrayContaining([expect.objectContaining({ number: 51000 })])
        });

        expectProcedureResult(await executeProcedure(10), 10, 1);
        const committedResult = await dataSource.transaction(scope =>
            scope.executeProcedure({
                name: procedureName,
                args: [
                    20,
                    { mode: 'out', type: { type: 'integer' } },
                    { mode: 'inout', value: 2, type: { type: 'integer' } },
                    { mode: 'out', type: { type: 'decimal', precision: 38, scale: 18 } },
                    {
                        mode: 'inout',
                        value: '12345678901234567890.123456789012345678',
                        type: { type: 'decimal', precision: 38, scale: 18 }
                    }
                ]
            })
        );
        expectProcedureResult(committedResult, 20, 2);

        const rollback = new Error('rollback temporary procedure write');
        await expect(dataSource.transaction(async scope => {
            const result = await scope.executeProcedure({
                name: procedureName,
                args: [
                    30,
                    { mode: 'out', type: { type: 'integer' } },
                    { mode: 'inout', value: 2, type: { type: 'integer' } },
                    { mode: 'out', type: { type: 'decimal', precision: 38, scale: 18 } },
                    {
                        mode: 'inout',
                        value: '12345678901234567890.123456789012345678',
                        type: { type: 'decimal', precision: 38, scale: 18 }
                    }
                ]
            });
            expectProcedureResult(result, 30, 3);
            throw rollback;
        })).rejects.toBe(rollback);

        const verificationConnection = await procedureDriver.acquireConnection();
        try {
            const result = await verificationConnection.execute<{ row_count: number }>({
                sql: `SELECT COUNT(*) AS row_count FROM [${resultTableName}]`
            });
            expect(result.rows).toEqual([{ row_count: 2 }]);
        } finally {
            await verificationConnection.release();
        }
    } finally {
        await dataSource.close();
    }

    if (!connection) throw new Error('SQL Server integration connection was not initialized.');
    const cleanup = await connection.execute({
        sql: 'SELECT OBJECT_ID(@p0) AS result_table_id',
        parameters: [`tempdb..${resultTableName}`]
    });
    expect(cleanup.rows).toEqual([{ result_table_id: null }]);
});

it('confirms scoped DDL grants and documents OUTPUT behavior with persistent-table triggers', async () => {
    if (!connection) throw new Error('SQL Server integration connection was not initialized.');

    const permissions = await connection.execute({
        sql: 'SELECT DB_NAME() AS database_name, USER_NAME() AS database_user, ' +
            'IS_SRVROLEMEMBER(N\'sysadmin\') AS is_sysadmin, ' +
            'IS_ROLEMEMBER(N\'db_owner\') AS is_db_owner, ' +
        'IS_ROLEMEMBER(N\'db_ddladmin\') AS is_db_ddladmin, ' +
        'IS_ROLEMEMBER(N\'db_securityadmin\') AS is_db_securityadmin, ' +
        'IS_ROLEMEMBER(N\'db_accessadmin\') AS is_db_accessadmin, ' +
        'IS_ROLEMEMBER(N\'db_datareader\') AS is_db_datareader, ' +
        'IS_ROLEMEMBER(N\'db_datawriter\') AS is_db_datawriter, ' +
            'HAS_PERMS_BY_NAME(DB_NAME(), N\'DATABASE\', N\'CREATE TABLE\') AS can_create_table, ' +
        'CASE WHEN EXISTS (SELECT 1 FROM sys.database_permissions ' +
        'WHERE grantee_principal_id = DATABASE_PRINCIPAL_ID(USER_NAME()) ' +
        'AND state IN (\'G\', \'W\') AND (' +
        '(class = 0 AND permission_name IN (N\'CONTROL\', N\'ALTER\', ' +
        'N\'CREATE SCHEMA\', N\'ALTER ANY SCHEMA\', N\'ALTER ANY USER\', ' +
        'N\'ALTER ANY ROLE\', N\'TAKE OWNERSHIP\')) OR ' +
        `(class = 3 AND major_id <> SCHEMA_ID(N'${persistentTestSchema}') ` +
        'AND permission_name IN (N\'CONTROL\', N\'ALTER\', N\'TAKE OWNERSHIP\'))' +
        ')) THEN 1 ELSE 0 END AS has_broad_permissions, ' +
            `HAS_PERMS_BY_NAME(N'${persistentTestSchema}', N'SCHEMA', N'ALTER') AS can_alter_schema, ` +
            `HAS_PERMS_BY_NAME(N'${persistentTestSchema}', N'SCHEMA', N'INSERT') AS can_insert, ` +
            `HAS_PERMS_BY_NAME(N'${persistentTestSchema}', N'SCHEMA', N'UPDATE') AS can_update, ` +
            `HAS_PERMS_BY_NAME(N'${persistentTestSchema}', N'SCHEMA', N'DELETE') AS can_delete, ` +
            `HAS_PERMS_BY_NAME(N'${persistentTestSchema}', N'SCHEMA', N'SELECT') AS can_select`
    });
    expect(permissions.rows).toEqual([{
        database_name: 'tyorm_test',
        database_user: testConnectionConfig().username,
        is_sysadmin: 0,
        is_db_owner: 0,
        is_db_ddladmin: 0,
        is_db_securityadmin: 0,
        is_db_accessadmin: 0,
        is_db_datareader: 0,
        is_db_datawriter: 0,
        can_create_table: 1,
        has_broad_permissions: 0,
        can_alter_schema: 1,
        can_insert: 1,
        can_update: 1,
        can_delete: 1,
        can_select: 1
    }]);

    const table = `[${persistentTestSchema}].[${persistentTriggerTableName}]`;
    const auditTable = `[${persistentTestSchema}].[${persistentAuditTableName}]`;
    const trigger = `[${persistentTestSchema}].[${persistentTriggerName}]`;
    let dataSource: DataSource | undefined;

    try {
        await connection.execute({
            sql: `CREATE TABLE ${table} (id int NOT NULL PRIMARY KEY, label nvarchar(100) NOT NULL)`
        });
        await connection.execute({
            sql: `CREATE TABLE ${auditTable} (row_id int NOT NULL)`
        });
        await connection.execute({
            sql: `CREATE TRIGGER ${trigger} ON ${table} AFTER INSERT, UPDATE, DELETE AS BEGIN ` +
                'SET NOCOUNT ON; ' +
                `INSERT INTO ${auditTable} (row_id) SELECT id FROM inserted; END`
        });

        dataSource = await DataSource.connect({
            ...testConnectionConfig(),
            entities: [PersistentTriggerRow],
            providers: { sqlserver: sqlServerProvider }
        });

        await connection.execute({
            sql: `INSERT INTO ${table} (id, label) VALUES (1, @p0)`,
            parameters: ['seed']
        });
        await expect(dataSource.executeMutation({
            kind: 'insert',
            entity: PersistentTriggerRow,
            values: { id: 2, label: 'blocked insert' }
        })).rejects.toMatchObject({ number: 334 });
        await expect(dataSource.executeMutation({
            kind: 'update',
            entity: PersistentTriggerRow,
            key: { id: 1 },
            values: { label: 'blocked update' }
        })).rejects.toMatchObject({ number: 334 });
        await expect(dataSource.executeMutation({
            kind: 'delete',
            entity: PersistentTriggerRow,
            key: { id: 1 }
        })).rejects.toMatchObject({ number: 334 });

        const rows = await connection.execute({
            sql: `SELECT id, label FROM ${table}`
        });
        expect(rows.rows).toEqual([{ id: 1, label: 'seed' }]);
        const audit = await connection.execute({
            sql: `SELECT row_id FROM ${auditTable}`
        });
        expect(audit.rows).toEqual([{ row_id: 1 }]);
    } finally {
        if (dataSource) await dataSource.close();
        await connection.execute({ sql: `DROP TRIGGER IF EXISTS ${trigger}` });
        await connection.execute({ sql: `DROP TABLE IF EXISTS ${auditTable}` });
        await connection.execute({ sql: `DROP TABLE IF EXISTS ${table}` });
    }

    const cleanup = await connection.execute({
        sql: 'SELECT name FROM sys.objects ' +
            'WHERE schema_id = SCHEMA_ID(@p0) AND name IN (@p1, @p2, @p3)',
        parameters: [
            persistentTestSchema,
            persistentTriggerTableName,
            persistentAuditTableName,
            persistentTriggerName
        ]
    });
    expect(cleanup.rows).toEqual([]);
});

it('executes and cleans up mutations on unique global temporary tables', async () => {
    const dataSource = await DataSource.connect({
        ...testConnectionConfig(),
        entities: [GeneratedMutationRow, AssignedMutationRow],
        providers: {
            sqlserver: () => ({
                driver: new TemporaryTableSqlServerDriver(),
                compiler: new SqlServerSelectCompiler()
            })
        }
    });

    try {
        const generatedRepository = dataSource.getRepository(GeneratedMutationRow);
        await expect(dataSource.executeMutation({
            kind: 'insert',
            entity: GeneratedMutationRow,
            values: { label: 'blocked' }
        })).rejects.toMatchObject({ number: 547 });

        const inserted = await dataSource.executeMutation({
            kind: 'insert',
            entity: GeneratedMutationRow,
            values: { label: "O'Brien" }
        });
        const id = inserted.rows[0]?.id;
        if (typeof id !== 'number') throw new Error('Expected an integer identity value.');
        expect(inserted).toMatchObject({
            affectedRows: 1,
            rows: [{ id, label: "O'Brien" }]
        });

        const rollback = new Error('rollback temporary update');
        await expect(dataSource.transaction(async scope => {
            await expect(scope.executeMutation({
                kind: 'update',
                entity: GeneratedMutationRow,
                key: { id },
                values: { label: 'rolled back' }
            })).resolves.toMatchObject({
                affectedRows: 1,
                rows: [{ id, label: 'rolled back' }]
            });
            throw rollback;
        })).rejects.toBe(rollback);
        await expect(generatedRepository.findById(id))
            .resolves.toMatchObject({ label: "O'Brien" });

        const assignedRepository = dataSource.getRepository(AssignedMutationRow);
        const assignedKey = { tenantId: 7, key: 'settings' };
        await expect(assignedRepository.save({ ...assignedKey, label: "O'Brien" }))
            .resolves.toMatchObject({ ...assignedKey, label: "O'Brien" });
        await expect(assignedRepository.save({ ...assignedKey, label: 'updated' }))
            .resolves.toMatchObject({ ...assignedKey, label: 'updated' });
        await expect(assignedRepository.save(assignedKey))
            .resolves.toMatchObject({ ...assignedKey, label: 'updated' });

        const competingDataSource = await DataSource.connect({
            ...testConnectionConfig(),
            entities: [GeneratedMutationRow, AssignedMutationRow],
            providers: { sqlserver: sqlServerProvider }
        });
        try {
            const concurrentKey = { tenantId: 8, key: 'concurrent' };
            const competingRepository = competingDataSource.getRepository(AssignedMutationRow);
            const concurrentSaves = await Promise.all([
                assignedRepository.save({ ...concurrentKey, label: 'first writer' }),
                competingRepository.save({ ...concurrentKey, label: 'second writer' })
            ]);

            expect(concurrentSaves).toHaveLength(2);
            expect(concurrentSaves.every(row =>
                row.tenantId === concurrentKey.tenantId &&
                row.key === concurrentKey.key
            )).toBe(true);

            const persisted = await assignedRepository.findById(concurrentKey);
            expect(['first writer', 'second writer']).toContain(persisted?.label);
            await expect(assignedRepository.count()).resolves.toBe(2n);

            const freshKey = { tenantId: 9, key: 'new' };
            await expect(assignedRepository.saveMany([
                { ...assignedKey, label: "O'Brien" }, { ...freshKey, label: null }
            ])).resolves.toBe(2);
            await expect(assignedRepository.findById(assignedKey)).resolves.toMatchObject({ label: "O'Brien" });
            await expect(assignedRepository.findById(freshKey)).resolves.toMatchObject({ label: null });

            await expect(dataSource.transaction(async scope => {
                await expect(scope.getRepository(AssignedMutationRow).saveMany([
                    { ...assignedKey, label: 'rolled back' }, { ...freshKey, label: 'rolled back' }
                ])).resolves.toBe(2);
                throw rollback;
            })).rejects.toBe(rollback);
            await expect(assignedRepository.findById(freshKey)).resolves.toMatchObject({ label: null });
        } finally {
            await competingDataSource.close();
        }

        await expect(dataSource.executeMutation({
            kind: 'delete',
            entity: GeneratedMutationRow,
            key: { id }
        })).resolves.toMatchObject({
            affectedRows: 1,
            rows: [{ id, label: "O'Brien" }]
        });
        await expect(generatedRepository.findById(id)).resolves.toBeNull();
        await expect(dataSource.executeMutation({
            kind: 'delete',
            entity: GeneratedMutationRow,
            key: { id }
        })).resolves.toMatchObject({ affectedRows: 0, rows: [] });
    } finally {
        await dataSource.close();
    }

    if (!connection) throw new Error('SQL Server integration connection was not initialized.');
    const cleanup = await connection.execute({
        sql: 'SELECT OBJECT_ID(@p0) AS generated_table_id, OBJECT_ID(@p1) AS assigned_table_id',
        parameters: [
            `tempdb..${generatedTableName}`,
            `tempdb..${assignedTableName}`
        ]
    });
    expect(cleanup.rows).toEqual([{ generated_table_id: null, assigned_table_id: null }]);
});

it('serializes concurrent assigned-key saves on a persistent test table', async () => {
    if (!connection) throw new Error('SQL Server integration connection was not initialized.');

    const table = `[${persistentTestSchema}].[${persistentConcurrencyTableName}]`;
    let firstDataSource: DataSource | undefined;
    let secondDataSource: DataSource | undefined;
    let tableCreated = false;

    try {
        await connection.execute({
            sql: `CREATE TABLE ${table} (id int NOT NULL PRIMARY KEY, label nvarchar(100) NOT NULL)`
        });
        tableCreated = true;

        firstDataSource = await DataSource.connect({
            ...testConnectionConfig(),
            entities: [PersistentConcurrencyRow],
            providers: { sqlserver: sqlServerProvider }
        });
        secondDataSource = await DataSource.connect({
            ...testConnectionConfig(),
            entities: [PersistentConcurrencyRow],
            providers: { sqlserver: sqlServerProvider }
        });

        const key = { id: 901001 };
        const firstRepository = firstDataSource.getRepository(PersistentConcurrencyRow);
        const secondRepository = secondDataSource.getRepository(PersistentConcurrencyRow);
        const savedRows = await Promise.all([
            firstRepository.save({ ...key, label: 'first writer' }),
            secondRepository.save({ ...key, label: 'second writer' })
        ]);

        expect(savedRows).toHaveLength(2);
        expect(savedRows.every(row => row.id === key.id)).toBe(true);
        await expect(firstRepository.count()).resolves.toBe(1n);
        const persisted = await firstRepository.findById(key.id);
        expect(['first writer', 'second writer']).toContain(persisted?.label);
    } finally {
        if (secondDataSource) await secondDataSource.close();
        if (firstDataSource) await firstDataSource.close();
        if (tableCreated) {
            await connection.execute({ sql: `DROP TABLE IF EXISTS ${table}` });
        }
        const cleanup = await connection.execute({
            sql: 'SELECT OBJECT_ID(@p0) AS table_id',
            parameters: [`${persistentTestSchema}.${persistentConcurrencyTableName}`]
        });
        expect(cleanup.rows).toEqual([{ table_id: null }]);
    }
});

it('persists decimal scale, NULL, and ORM defaults on a persistent test table', async () => {
    if (!connection) throw new Error('SQL Server integration connection was not initialized.');

    const table = `[${persistentTestSchema}].[${persistentValuesTableName}]`;
    let dataSource: DataSource | undefined;
    let tableCreated = false;

    try {
        await connection.execute({
            sql: `CREATE TABLE ${table} (` +
                'id int NOT NULL PRIMARY KEY, amount decimal(18, 4) NOT NULL, ' +
                'precise_amount decimal(38, 18) NOT NULL, ' +
                'optional_text nvarchar(100) NULL, default_text nvarchar(100) NOT NULL)'
        });
        tableCreated = true;

        dataSource = await DataSource.connect({
            ...testConnectionConfig(),
            entities: [PersistentValuesRow],
            providers: { sqlserver: sqlServerProvider }
        });

        const row = await dataSource.getRepository(PersistentValuesRow).save({
            id: 901002,
            amount: '123456789.1234',
            preciseAmount: '12345678901234567890.123456789012345678',
            optionalText: null
        });

        expect(row).toEqual({
            id: 901002,
            amount: '123456789.1234',
            preciseAmount: '12345678901234567890.123456789012345678',
            optionalText: null,
            defaultText: 'from-metadata'
        });

        const exactValues = await connection.execute({
            sql: `SELECT CONVERT(varchar(40), amount) AS amount_text, ` +
                'CONVERT(varchar(41), precise_amount) AS precise_amount_text, ' +
                'optional_text, default_text ' +
                `FROM ${table} WHERE id = @p0`,
            parameters: [901002]
        });
        expect(exactValues.rows).toEqual([{
            amount_text: '123456789.1234',
            precise_amount_text: '12345678901234567890.123456789012345678',
            optional_text: null,
            default_text: 'from-metadata'
        }]);
        await expect(dataSource.getRepository(PersistentValuesRow).findById(901002))
            .resolves.toEqual(row);
        const preciseAmount = column('v', 'preciseAmount');
        const aggregates = await dataSource.execute({
            kind: 'select',
            from: { entity: PersistentValuesRow, alias: 'v' },
            selections: [
                { expression: sum(preciseAmount), alias: 'total' },
                { expression: avg(preciseAmount), alias: 'average' }
            ],
            joins: [],
            where: eq(column('v', 'id'), param('id')),
            orderBy: [],
            distinct: false
        }, { id: 901002 });
        expect(aggregates.rows).toEqual([{
            total: '12345678901234567890.123456789012345678',
            average: '12345678901234567890.123456789012345678'
        }]);
    } finally {
        if (dataSource) await dataSource.close();
        if (tableCreated) {
            await connection.execute({ sql: `DROP TABLE IF EXISTS ${table}` });
        }
        const cleanup = await connection.execute({
            sql: 'SELECT OBJECT_ID(@p0) AS table_id',
            parameters: [`${persistentTestSchema}.${persistentValuesTableName}`]
        });
        expect(cleanup.rows).toEqual([{ table_id: null }]);
    }
});

it('preserves SQL Server bigint, date, datetime, bit, UUID, and NULL result types', async () => {
    if (!connection) throw new Error('SQL Server integration connection was not initialized.');

    const table = `[${typedValuesTableName}]`;
    const correlationId = 'c43b6a18-4f20-4e31-bfea-936e21ce7c59';
    const dateValue = new Date('2026-12-01T00:00:00.000Z');
    const datetimeValue = new Date('2026-12-01T11:30:00.123Z');
    let dataSource: DataSource | undefined;
    let tableCreated = false;

    try {
        await connection.execute({
            sql: `CREATE TABLE ${table} (` +
                'id int NOT NULL PRIMARY KEY, big_value bigint NOT NULL, ' +
                'date_value date NOT NULL, datetime_value datetime2(3) NOT NULL, ' +
                'enabled bit NOT NULL, correlation_id uniqueidentifier NOT NULL, ' +
                'optional_date date NULL)'
        });
        tableCreated = true;
        await connection.execute({
            sql: `INSERT INTO ${table} (` +
                'id, big_value, date_value, datetime_value, enabled, correlation_id, optional_date) ' +
                'VALUES (@p0, @p1, @p2, @p3, @p4, @p5, @p6)',
            parameters: [1, 9007199254740993n, dateValue, datetimeValue, true, correlationId, null]
        });

        dataSource = await DataSource.connect({
            ...testConnectionConfig(),
            entities: [SqlServerTypedValueRow],
            providers: { sqlserver: sqlServerProvider }
        });

        const row = await dataSource.getRepository(SqlServerTypedValueRow).findById(1);

        expect(row).not.toBeNull();
        expect(row?.bigValue).toBe('9007199254740993');
        expect(row?.dateValue).toBeInstanceOf(Date);
        expect(row?.dateValue.toISOString().slice(0, 10)).toBe('2026-12-01');
        expect(row?.datetimeValue).toBeInstanceOf(Date);
        expect(row?.datetimeValue.toISOString()).toBe('2026-12-01T11:30:00.123Z');
        expect(row?.enabled).toBe(true);
        expect(row?.correlationId.toLowerCase()).toBe(correlationId);
        expect(row?.optionalDate).toBeNull();
    } finally {
        if (dataSource) await dataSource.close();
        if (tableCreated) {
            await connection.execute({ sql: `DROP TABLE IF EXISTS ${table}` });
        }
        const cleanup = await connection.execute({
            sql: 'SELECT OBJECT_ID(@p0) AS table_id',
            parameters: [`tempdb..${typedValuesTableName}`]
        });
        expect(cleanup.rows).toEqual([{ table_id: null }]);
    }
});

it('executes OneToOne and ManyToMany joins in both orientations and joins composite keys', async () => {
    if (!connection) throw new Error('SQL Server integration connection was not initialized.');

    const tableNames = [
        oneToOneAccountsTableName,
        oneToOneProfilesTableName,
        relationUsersTableName,
        relationRolesTableName,
        relationMembershipsTableName,
        compositeSourcesTableName,
        compositeTargetsTableName
    ];
    let dataSource: DataSource | undefined;

    try {
        await connection.execute({
            sql: `CREATE TABLE [${oneToOneAccountsTableName}] (` +
                'account_id int NOT NULL PRIMARY KEY, profile_id int NOT NULL)'
        });
        await connection.execute({
            sql: `CREATE TABLE [${oneToOneProfilesTableName}] (` +
                'profile_id int NOT NULL PRIMARY KEY, display_name nvarchar(100) NOT NULL)'
        });
        await connection.execute({
            sql: `CREATE TABLE [${relationUsersTableName}] (` +
                'user_id int NOT NULL PRIMARY KEY, user_name nvarchar(100) NOT NULL)'
        });
        await connection.execute({
            sql: `CREATE TABLE [${relationRolesTableName}] (` +
                'role_id int NOT NULL PRIMARY KEY, role_name nvarchar(100) NOT NULL)'
        });
        await connection.execute({
            sql: `CREATE TABLE [${relationMembershipsTableName}] (` +
                'user_id int NOT NULL, role_id int NOT NULL, PRIMARY KEY (user_id, role_id))'
        });
        await connection.execute({
            sql: `CREATE TABLE [${compositeTargetsTableName}] (` +
                'region_id int NOT NULL, target_id int NOT NULL, target_name nvarchar(100) NOT NULL, ' +
                'PRIMARY KEY (region_id, target_id))'
        });
        await connection.execute({
            sql: `CREATE TABLE [${compositeSourcesTableName}] (` +
                'source_id int NOT NULL PRIMARY KEY, target_region_id int NOT NULL, target_id int NOT NULL)'
        });

        await connection.execute({
            sql: `INSERT INTO [${oneToOneProfilesTableName}] (profile_id, display_name) ` +
                'VALUES (@p0, @p1)',
            parameters: [21, 'Profile 21']
        });
        await connection.execute({
            sql: `INSERT INTO [${oneToOneAccountsTableName}] (account_id, profile_id) VALUES (@p0, @p1)`,
            parameters: [11, 21]
        });
        await connection.execute({
            sql: `INSERT INTO [${relationUsersTableName}] (user_id, user_name) VALUES (@p0, @p1)`,
            parameters: [31, 'User 31']
        });
        await connection.execute({
            sql: `INSERT INTO [${relationRolesTableName}] (role_id, role_name) VALUES (@p0, @p1)`,
            parameters: [41, 'Role 41']
        });
        await connection.execute({
            sql: `INSERT INTO [${relationMembershipsTableName}] (user_id, role_id) VALUES (@p0, @p1)`,
            parameters: [31, 41]
        });
        await connection.execute({
            sql: `INSERT INTO [${compositeTargetsTableName}] (region_id, target_id, target_name) ` +
                'VALUES (@p0, @p1, @p2)',
            parameters: [51, 61, 'Target 51/61']
        });
        await connection.execute({
            sql: `INSERT INTO [${compositeSourcesTableName}] ` +
                '(source_id, target_region_id, target_id) VALUES (@p0, @p1, @p2)',
            parameters: [71, 51, 61]
        });

        dataSource = await DataSource.connect({
            ...testConnectionConfig(),
            entities: [
                SqlServerOneToOneAccount,
                SqlServerOneToOneProfile,
                SqlServerRelationUser,
                SqlServerRelationRole,
                SqlServerCompositeSource,
                SqlServerCompositeTarget
            ],
            providers: { sqlserver: sqlServerProvider }
        });

        const accountJoin = await dataSource.execute({
            kind: 'select',
            from: { entity: SqlServerOneToOneAccount, alias: 'a' },
            selections: [
                { expression: column('a', 'accountId'), alias: 'accountId' },
                { expression: column('p', 'displayName'), alias: 'displayName' }
            ],
            joins: [{
                kind: 'join',
                type: 'inner',
                sourceAlias: 'a',
                relation: 'profile',
                alias: 'p'
            }],
            where: eq(column('a', 'accountId'), param('accountId')),
            orderBy: [],
            distinct: false
        }, { accountId: 11 });
        expect(accountJoin.rows).toEqual([{ accountId: 11, displayName: 'Profile 21' }]);

        const profileJoin = await dataSource.execute({
            kind: 'select',
            from: { entity: SqlServerOneToOneProfile, alias: 'p' },
            selections: [
                { expression: column('p', 'profileId'), alias: 'profileId' },
                { expression: column('a', 'accountId'), alias: 'accountId' }
            ],
            joins: [{
                kind: 'join',
                type: 'left',
                sourceAlias: 'p',
                relation: 'account',
                alias: 'a'
            }],
            where: eq(column('p', 'profileId'), param('profileId')),
            orderBy: [],
            distinct: false
        }, { profileId: 21 });
        expect(profileJoin.rows).toEqual([{ profileId: 21, accountId: 11 }]);

        const userRoles = await dataSource.execute({
            kind: 'select',
            from: { entity: SqlServerRelationUser, alias: 'u' },
            selections: [
                { expression: column('u', 'userName'), alias: 'userName' },
                { expression: column('r', 'roleName'), alias: 'roleName' }
            ],
            joins: [{
                kind: 'join',
                type: 'inner',
                sourceAlias: 'u',
                relation: 'roles',
                alias: 'r'
            }],
            where: eq(column('u', 'userId'), param('userId')),
            orderBy: [],
            distinct: false
        }, { userId: 31 });
        expect(userRoles.rows).toEqual([{ userName: 'User 31', roleName: 'Role 41' }]);

        const roleUsers = await dataSource.execute({
            kind: 'select',
            from: { entity: SqlServerRelationRole, alias: 'r' },
            selections: [
                { expression: column('r', 'roleName'), alias: 'roleName' },
                { expression: column('u', 'userName'), alias: 'userName' }
            ],
            joins: [{
                kind: 'join',
                type: 'left',
                sourceAlias: 'r',
                relation: 'users',
                alias: 'u',
                on: eq(column('u', 'userName'), param('missingName'))
            }],
            where: eq(column('r', 'roleId'), param('roleId')),
            orderBy: [],
            distinct: false
        }, { missingName: 'no matching user', roleId: 41 });
        expect(roleUsers.rows).toEqual([{ roleName: 'Role 41', userName: null }]);

        const compositeJoin = await dataSource.execute({
            kind: 'select',
            from: { entity: SqlServerCompositeSource, alias: 's' },
            selections: [
                { expression: column('s', 'sourceId'), alias: 'sourceId' },
                { expression: column('t', 'regionId'), alias: 'regionId' },
                { expression: column('t', 'targetId'), alias: 'targetId' },
                { expression: column('t', 'targetName'), alias: 'targetName' }
            ],
            joins: [{
                kind: 'join',
                type: 'inner',
                sourceAlias: 's',
                relation: 'target',
                alias: 't'
            }],
            where: eq(column('s', 'sourceId'), param('sourceId')),
            orderBy: [],
            distinct: false
        }, { sourceId: 71 });
        expect(compositeJoin.rows).toEqual([{
            sourceId: 71,
            regionId: 51,
            targetId: 61,
            targetName: 'Target 51/61'
        }]);
    } finally {
        if (dataSource) await dataSource.close();
        for (const tableName of tableNames) {
            await connection.execute({ sql: `DROP TABLE IF EXISTS [${tableName}]` });
        }
    }

    const cleanup = await connection.execute({
        sql: tableNames.map((_, index) =>
            `SELECT OBJECT_ID(@p${index}) AS table_id`
        ).join(' UNION ALL '),
        parameters: tableNames.map(tableName => `tempdb..${tableName}`)
    });
    expect(cleanup.rows).toEqual(tableNames.map(() => ({ table_id: null })));
});

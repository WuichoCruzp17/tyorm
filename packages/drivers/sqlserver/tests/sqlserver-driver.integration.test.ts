import type { DatabaseConnection, DriverConfig } from '@tyorm/core';
import {
    Column,
    DataSource,
    Entity,
    JoinColumn,
    JoinTable,
    ManyToMany,
    ManyToOne,
    OneToMany,
    PrimaryKey,
    column,
    eq,
    param,
    type SelectQuery
} from '@tyorm/core';
import { randomUUID } from 'node:crypto';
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
                    '@input int, @output int OUTPUT, @inout int OUTPUT AS BEGIN ' +
                    "SET NOCOUNT ON; IF @input < 0 THROW 51000, 'synthetic procedure failure', 1; " +
                    'SET @output = @input + 1; ' +
                    'SET @inout = @inout + @input; ' +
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
                { mode: 'inout', value: 2, type: { type: 'integer' } }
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
            expect(result.outputParameters).toEqual([undefined, input + 1, input + 2]);
        };

        await expect(executeProcedure(-1)).rejects.toMatchObject({ number: 51000 });
        await expect(dataSource.transaction(scope => scope.executeProcedure({
            name: procedureName,
            args: [
                -2,
                { mode: 'out', type: { type: 'integer' } },
                { mode: 'inout', value: 2, type: { type: 'integer' } }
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
                    { mode: 'inout', value: 2, type: { type: 'integer' } }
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
                    { mode: 'inout', value: 2, type: { type: 'integer' } }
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

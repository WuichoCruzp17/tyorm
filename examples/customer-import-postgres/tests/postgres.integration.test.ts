import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { DataSource } from '@tyorm-project/core';
import { postgresProvider } from '@tyorm-project/postgres';
import { Customer } from '../src/customer.js';
import { customerBatchExecutor, importCustomers } from '../src/import-customers.js';
import { createImportServer } from '../src/server.js';

test('imports, upserts and rolls back a failed chunk in PostgreSQL', {
    skip: process.env.CUSTOMER_IMPORT_TEST_DATABASE !== 'customer_import_test',
}, async (context) => {
    const database = await DataSource.connect({
        type: 'postgres',
        host: '127.0.0.1',
        port: Number(process.env.CUSTOMER_IMPORT_TEST_PORT),
        database: 'customer_import_test',
        username: process.env.CUSTOMER_IMPORT_TEST_USER ?? 'customer_import',
        password: process.env.CUSTOMER_IMPORT_TEST_PASSWORD,
        providers: { postgres: postgresProvider },
        entities: [Customer],
    });
    context.after(async () => database.close());
    const customers = database.getRepository(Customer);
    assert.equal(await customers.count(), 0n);
    const executor = customerBatchExecutor(database);
    const server = createImportServer((path, signal) => importCustomers(path, executor, signal));
    context.after(() => new Promise<void>((resolve, reject) => {
        server.close((error) => {
            if (error) reject(error);
            else resolve();
        });
    }));
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    const address = server.address();
    assert(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/customers/import`;
    const upload = async (rows: string) => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv', Accept: 'application/json' },
        body: 'Index,Customer Id,First Name,Last Name,Subscription Date\n' + rows,
    });

    const response = await upload('1,TEST-C001,Ana,López,2025-04-15\n');
    assert.equal(response.status, 200);
    assert.partialDeepStrictEqual(await response.json(), { metrics: { upsertedCount: 1 } });

    const updated = await upload('2,TEST-C001,Ana,Ruiz,2025-04-16\n3,TEST-C004,Luis,Ruiz,2025-04-17\n4,TEST-C001,Ana,Núñez,2025-04-18\n');
    assert.equal(updated.status, 200);
    assert.partialDeepStrictEqual(await updated.json(), { metrics: { upsertedCount: 3 } });

    assert.equal(await customers.count(), 2n);
    assert.equal((await customers.findById('TEST-C001'))?.lastName, 'Núñez');

    const failed = await upload('3,TEST-C002,Luis,Ruiz,2025-04-17\n4,TEST-C003,Eva,López,2025-02-30\n');
    assert.equal(failed.status, 500);
    assert.partialDeepStrictEqual(await failed.json(), {
        metrics: { unknownCount: 2 },
        errors: [{ scope: 'CHUNK', stage: 'DB_EXECUTION', code: '22008' }],
    });
    assert.equal(await customers.findById('TEST-C002'), null);
    assert.equal(await customers.count(), 2n);
});

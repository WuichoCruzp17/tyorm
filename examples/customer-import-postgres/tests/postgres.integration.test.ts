import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { DataSource } from '@tyorm/core';
import { postgresProvider } from '@tyorm/postgres';
import { Customer } from '../src/customer.js';
import { customerBatchExecutor, importCustomers } from '../src/import-customers.js';
import { createImportServer } from '../src/server.js';

test('imports, upserts and rolls back a failed chunk in PostgreSQL', {
    skip: process.env.CUSTOMER_IMPORT_TEST_DATABASE !== 'customer_import_test',
}, async () => {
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
    try {
        const customers = database.getRepository(Customer);
        assert.equal(await customers.count(), 0n);
        const executor = customerBatchExecutor(database);
        await using server = createImportServer((path, signal) => importCustomers(path, executor, signal));
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const address = server.address();
        assert(address && typeof address !== 'string');
        const url = `http://127.0.0.1:${address.port}/customers/import`;
        const upload = async (rows: string) => fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/csv' },
            body: 'Index,Customer Id,First Name,Last Name,Subscription Date\n' + rows,
        });

        const response = await upload('1,TEST-C001,Ana,López,2025-04-15\n');
        assert.equal(response.status, 200);
        assert.equal((await response.json()).metrics.upsertedCount, 1);

        const updated = await upload('2,TEST-C001,Ana,Ruiz,2025-04-16\n');
        assert.equal(updated.status, 200);
        assert.equal((await updated.json()).metrics.upsertedCount, 1);

        assert.equal(await customers.count(), 1n);
        assert.equal((await customers.findById('TEST-C001'))?.lastName, 'Ruiz');

        const failed = await upload('3,TEST-C002,Luis,Ruiz,2025-04-17\n4,TEST-C003,Eva,López,2025-02-30\n');
        assert.equal(failed.status, 500);
        assert.equal((await failed.json()).metrics.unknownCount, 2);
        assert.equal(await customers.findById('TEST-C002'), null);
        assert.equal(await customers.count(), 1n);
    } finally {
        await database.close();
    }
});

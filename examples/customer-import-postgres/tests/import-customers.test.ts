import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { importCustomers } from '../src/import-customers.js';

test('sends a batch of upserts using the actual CSV headers and key', async () => {
    const path = fileURLToPath(new URL('../../fixtures/customers.csv', import.meta.url));
    const report = await importCustomers(path, {
        async executeBatchMutation(request) {
            assert.equal(request.action, 'UPSERT');
            assert.equal(request.entityName, 'Customer');
            assert.equal(request.records.length, 2);
            assert.deepEqual(request.records[0]?.key, { 'Customer Id': 'C001' });
            return { affectedRows: request.records.length };
        },
    });
    assert.equal(report.metrics.upsertedCount, 2);
    assert.equal(report.status, 'COMPLETED');
});

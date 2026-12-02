import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { importCustomers } from '../src/import-customers.js';
import { createImportServer } from '../src/server.js';

test('accepts raw CSV over HTTP and returns validation results', async () => {
    await using server = createImportServer((path, signal) => importCustomers(path, {
        async executeBatchMutation(request) {
            return { affectedRows: request.records.length };
        },
    }, signal));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/customers/import`;
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv' },
        body: 'Index,Customer Id,First Name,Last Name\n1,C001,Ana,López\nX,C002,Invalid,Index\n',
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.metrics.upsertedCount, 1);
    assert.equal(result.metrics.rejectedCount, 1);
    assert.equal(result.issues[0].line, '3');
    assert.equal((await fetch(url, { method: 'POST', body: '{}' })).status, 415);
});

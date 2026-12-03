import assert from 'node:assert/strict';
import { once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { importCustomers } from '../src/import-customers.js';
import { createImportServer } from '../src/server.js';

async function listenForImport(context: TestContext, server: ReturnType<typeof createImportServer>) {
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
    return `http://127.0.0.1:${address.port}/customers/import`;
}


test('accepts raw CSV over HTTP and returns validation results', async (context) => {
    const server = createImportServer((path, signal) => importCustomers(path, {
        async executeBatchMutation(request) {
            return { affectedRows: request.records.length };
        },
    }, signal));
    const url = await listenForImport(context, server);
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv', Accept: 'application/json' },
        body: 'Index,Customer Id,First Name,Last Name\n1,C001,Ana,López\nX,C002,Invalid,Index\n',
    });
    assert.equal(response.status, 200);
    const result: unknown = await response.json();
    assert.partialDeepStrictEqual(result, {
        metrics: { upsertedCount: 1, rejectedCount: 1 },

        issues: [{ line: '3' }],
    });
    assert(result !== null && typeof result === 'object' && 'timing' in result);
    const { timing } = result;
    assert(timing !== null && typeof timing === 'object');
    assert('uploadMs' in timing && typeof timing.uploadMs === 'number' && timing.uploadMs >= 0);
    assert('processingMs' in timing && typeof timing.processingMs === 'number' && timing.processingMs >= 0);
    assert('totalMs' in timing && typeof timing.totalMs === 'number');
    assert(timing.totalMs >= Math.max(timing.uploadMs, timing.processingMs));
    assert.equal((await fetch(url, { method: 'POST', body: '{}' })).status, 415);
});

test('rejects a body that exceeds the configured upload limit', async (context) => {
    const server = createImportServer(() => {
        assert.fail('An oversized upload must never reach Batch.');
    }, 8);
    const url = await listenForImport(context, server);
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv', Accept: 'application/json' },
        body: '123456789',
    });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: 'upload_too_large', maxUploadBytes: 8 });
});

test('summarizes a failed block in plain text by default', async (context) => {
    const server = createImportServer((path, signal) => importCustomers(path, {
        async executeBatchMutation() {
            throw Object.assign(new Error('Private database error detail'), { code: '42501' });
        },
    }, signal));
    const url = await listenForImport(context, server);
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv' },
        body: 'Index,Customer Id,First Name,Last Name\n1,C001,Ana,López\n',
    });

    assert.equal(response.status, 500);
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
    const summary = await response.text();
    assert.equal(summary.split('\n').slice(0, 5).join('\n') + '\n', [
        'Estado: PARTIAL_SUCCESS',
        'Falló: DB_EXECUTION, bloque chunk-1',
        'Motivo: Permisos insuficientes en PostgreSQL. [42501]',
        'Filas: leídas 1, guardadas 0, rechazadas 0, resultado desconocido 1, sin despachar 0',
        'Bloques: correctos 0, fallidos 1',
        '',
    ].join('\n'));
    assert.match(summary, /Rust \(asignaciones vivas\): \d+\.\d{2} \/ \d+\.\d{2} \/ \d+\.\d{2}/);
    assert.match(summary, /JavaScript \(heap usado\): \d+\.\d{2}/);
    assert.match(summary, /Proceso \(RSS\): \d+\.\d{2}/);
    assert.match(summary, /Tiempo \(s\): recepción \d+\.\d{3}, procesamiento \d+\.\d{3}, total \d+\.\d{3}/);
});

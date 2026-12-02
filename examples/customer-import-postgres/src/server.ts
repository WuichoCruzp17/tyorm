import { createServer, type ServerResponse } from 'node:http';
import { mkdtemp, open, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BatchConfigurationError, BatchSourceError } from '@tyorm/batch';
import { DataSource } from '@tyorm/core';
import { postgresProvider } from '@tyorm/postgres';
import { Customer } from './customer.js';
import { customerBatchExecutor, importCustomers } from './import-customers.js';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

function respond(response: ServerResponse, status: number, body: object) {
    if (response.destroyed || response.writableEnded) return;
    response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Connection': 'close',
    });
    response.end(JSON.stringify(body));
}

export function createImportServer(runImport: (path: string, signal: AbortSignal) => ReturnType<typeof importCustomers>) {
    let busy = false;
    return createServer({ requestTimeout: 60_000 }, async (request, response) => {
        if (request.url !== '/customers/import') return respond(response, 404, { error: 'not_found' });
        if (request.method !== 'POST') {
            response.setHeader('Allow', 'POST');
            return respond(response, 405, { error: 'method_not_allowed' });
        }
        if (request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'text/csv') {
            return respond(response, 415, { error: 'text_csv_required' });
        }
        if (Number(request.headers['content-length']) > MAX_UPLOAD_BYTES) {
            return respond(response, 413, { error: 'upload_too_large' });
        }
        if (busy) return respond(response, 409, { error: 'import_in_progress' });

        busy = true;
        const controller = new AbortController();
        response.once('close', () => {
            if (!response.writableFinished) controller.abort();
        });
        let result: { status: number; body: object } | undefined;
        let directory: string | undefined;
        let path: string | undefined;
        try {
            directory = await mkdtemp(join(tmpdir(), 'tyorm-customers-'));
            const uploadPath = join(directory, 'input.csv');
            const file = await open(uploadPath, 'wx', 0o600);
            path = uploadPath;
            let size = 0;
            try {
                for await (const chunk of request.iterator({ destroyOnReturn: false })) {
                    if (!Buffer.isBuffer(chunk)) throw new Error('Expected a binary upload.');
                    size += chunk.length;
                    if (size > MAX_UPLOAD_BYTES) return respond(response, 413, { error: 'upload_too_large' });
                    await file.writeFile(chunk);
                }
            } finally {
                await file.close();
            }
            if (size === 0) return respond(response, 400, { error: 'empty_csv' });
            if (controller.signal.aborted) return;

            const report = await runImport(uploadPath, controller.signal);
            const hasExecutionFailure = report.metrics.chunksFailed > 0
                || report.errors.some((error) => error.stage === 'DB_EXECUTION');
            const status = hasExecutionFailure || report.status === 'FAILED' ? 500 : 200;
            const body = {
                status: report.status,
                metrics: report.metrics,
                issues: report.items.filter((item) => item.status !== 'SUCCEEDED').slice(0, 100)
                    .map((item) => ({
                        line: item.sourcePosition?.lineStart.toString(),
                        status: item.status,
                        codes: item.errors?.map((error) => error.code),
                    })),
            };
            result = { status, body };
        } catch (error) {
            if (error instanceof BatchConfigurationError || error instanceof BatchSourceError) {
                respond(response, 422, { error: 'invalid_csv' });
            } else {
                respond(response, 500, { error: 'import_failed' });
            }
        } finally {
            try {
                if (path !== undefined) await unlink(path);
                if (directory !== undefined) await rmdir(directory);
            } catch {
                console.error('Could not remove a temporary import file or directory.');
            } finally {
                busy = false;
            }
        }
        if (result !== undefined) respond(response, result.status, result.body);
    });
}

function requiredEnvironment(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`Missing environment variable ${name}.`);
    return value;
}

if (import.meta.main) {
    const database = await DataSource.connect({
        type: 'postgres',
        host: process.env.PGHOST ?? '127.0.0.1',
        port: Number(process.env.PGPORT ?? 5432),
        database: requiredEnvironment('PGDATABASE'),
        username: requiredEnvironment('PGUSER'),
        password: requiredEnvironment('PGPASSWORD'),
        entities: [Customer],
        providers: { postgres: postgresProvider },
    });
    const executor = customerBatchExecutor(database);
    const server = createImportServer((path, signal) => importCustomers(path, executor, signal));
    server.once('error', (error) => {
        console.error(error.message);
        process.exitCode = 1;
        void database.close().catch(() => { process.exitCode = 1; });
    });
    const shutdown = () => server.close(() => {
        void database.close().catch(() => { process.exitCode = 1; });
    });
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    server.listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
}

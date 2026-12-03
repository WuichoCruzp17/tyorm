import { createServer, type ServerResponse } from 'node:http';
import { mkdtemp, open, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { batchNativeAllocatedBytes, BatchConfigurationError, BatchSourceError } from '@ferron-engine/batch';
import { DataSource } from '@tyorm-project/core';
import { postgresProvider } from '@tyorm-project/postgres';
import { Customer } from './customer.js';
import { customerBatchExecutor, importCustomers } from './import-customers.js';

const DEFAULT_MAX_UPLOAD_BYTES = 400 * 1024 * 1024;

function writeResponse(response: ServerResponse, status: number, body: object | string) {
    if (response.destroyed || response.writableEnded) return;
    response.writeHead(status, {
        'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
        Vary: 'Accept',
        'Connection': 'close',
    });
    response.end(typeof body === 'string' ? body : JSON.stringify(body));
}

const requestFailureReasons = {
    not_found: 'La ruta solicitada no existe.',
    method_not_allowed: 'Usa POST para importar el CSV.',
    text_csv_required: 'Envía el archivo con Content-Type: text/csv.',
    upload_too_large: 'El archivo supera el límite de carga.',
    import_in_progress: 'Ya hay una importación en curso.',
    empty_csv: 'El cuerpo de la solicitud está vacío.',
    invalid_csv: 'Batch no pudo abrir o validar el CSV.',
    import_failed: 'No se pudo procesar la solicitud.',
};

const databaseFailureReasons: Readonly<Record<string, string>> = {
    '42501': 'Permisos insuficientes en PostgreSQL.',
    '42P01': 'La tabla de destino no existe en PostgreSQL.',
    '42703': 'Falta una columna de destino en PostgreSQL.',
    '22007': 'Formato de fecha inválido.',
    '22008': 'Fecha fuera de rango.',
    '23502': 'Una columna obligatoria recibió un valor nulo.',
    '23505': 'Una restricción de unicidad rechazó la escritura.',
    '23514': 'Una restricción de validación rechazó la escritura.',
    ECONNREFUSED: 'No se pudo conectar a PostgreSQL.',
};

function readMemory() {
    const { heapUsed, rss } = process.memoryUsage();
    return { rustAllocatedBytes: batchNativeAllocatedBytes(), jsHeapUsedBytes: heapUsed, processRssBytes: rss };
}

async function measureImport(run: () => ReturnType<typeof importCustomers>) {
    const start = readMemory();
    let peakSampled = start;
    const sample = () => {
        const current = readMemory();
        peakSampled = {
            rustAllocatedBytes: Math.max(peakSampled.rustAllocatedBytes, current.rustAllocatedBytes),
            jsHeapUsedBytes: Math.max(peakSampled.jsHeapUsedBytes, current.jsHeapUsedBytes),
            processRssBytes: Math.max(peakSampled.processRssBytes, current.processRssBytes),
        };
        return current;
    };

    const timer = setInterval(sample, 100);
    try {
        const report = await run();
        const end = sample();
        return { report, memory: { start, peakSampled, end } };
    } finally {
        clearInterval(timer);
    }
}

const formatMiB = (bytes: number) => (bytes / (1024 * 1024)).toFixed(2);


function summarizeImport({ report, memory }: Awaited<ReturnType<typeof measureImport>>): string {
    const { metrics, errors } = report;
    const lines = [`Estado: ${report.status}`];
    const failure = errors[0];
    if (failure !== undefined) {
        const reason = databaseFailureReasons[failure.code] ?? 'La ejecución del lote falló.';
        const chunk = failure.chunkId === undefined ? '' : `, bloque ${failure.chunkId}`;
        lines.push(`Falló: ${failure.stage}${chunk}`, `Motivo: ${reason} [${failure.code}]`);
    }
    if (metrics.rejectedCount > 0) {
        const rejected = report.items.find((item) => item.status === 'REJECTED');
        const code = rejected?.errors[0]?.code;
        if (code !== undefined) lines.push(`Primera fila rechazada: ${code}`);
    }
    lines.push(
        `Filas: leídas ${metrics.totalRead}, guardadas ${metrics.upsertedCount}, rechazadas ${metrics.rejectedCount}, resultado desconocido ${metrics.unknownCount}, sin despachar ${metrics.undispatchedCount}`,
        `Bloques: correctos ${metrics.chunksSucceeded}, fallidos ${metrics.chunksFailed}`,
    );
    const { start, peakSampled, end } = memory;
    lines.push(
        'Memoria de importación (MiB, inicio / pico muestreado / fin):',
        `  Rust (asignaciones vivas): ${formatMiB(start.rustAllocatedBytes)} / ${formatMiB(peakSampled.rustAllocatedBytes)} / ${formatMiB(end.rustAllocatedBytes)}`,
        `  JavaScript (heap usado): ${formatMiB(start.jsHeapUsedBytes)} / ${formatMiB(peakSampled.jsHeapUsedBytes)} / ${formatMiB(end.jsHeapUsedBytes)}`,
        `  Proceso (RSS): ${formatMiB(start.processRssBytes)} / ${formatMiB(peakSampled.processRssBytes)} / ${formatMiB(end.processRssBytes)}`,
    );
    return lines.join('\n') + '\n';
}


export function createImportServer(
    runImport: (path: string, signal: AbortSignal) => ReturnType<typeof importCustomers>,
    maxUploadBytes = DEFAULT_MAX_UPLOAD_BYTES,
) {
    if (!Number.isSafeInteger(maxUploadBytes) || maxUploadBytes <= 0) {
        throw new Error('MAX_UPLOAD_BYTES must be a positive safe integer.');
    }
    let busy = false;
    return createServer({ requestTimeout: 60_000 }, async (request, response) => {
        const requestStartedAt = performance.now();
        const wantsJson = request.headers.accept?.split(',').some((entry) => {
            const [type, ...parameters] = entry.trim().toLowerCase().split(';');
            return type === 'application/json'
                && !parameters.some((parameter) => /^q=0(?:\.0+)?$/.test(parameter.trim()));
        }) ?? false;
        const fail = (status: number, error: keyof typeof requestFailureReasons, limit?: number) => {
            const body = wantsJson
                ? { error, maxUploadBytes: limit }
                : `Falló: ${requestFailureReasons[error]}${limit === undefined ? '' : ` Límite: ${limit} bytes.`} [${error}]\n`;
            writeResponse(response, status, body);
        };
        if (request.url !== '/customers/import') return fail(404, 'not_found');
        if (request.method !== 'POST') {
            response.setHeader('Allow', 'POST');
            return fail(405, 'method_not_allowed');
        }
        if (request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'text/csv') {
            return fail(415, 'text_csv_required');
        }
        if (Number(request.headers['content-length']) > maxUploadBytes) {
            return fail(413, 'upload_too_large', maxUploadBytes);
        }
        if (busy) return fail(409, 'import_in_progress');

        busy = true;
        const controller = new AbortController();
        response.once('close', () => {
            if (!response.writableFinished) controller.abort();
        });
        let result: {
            status: number;
            body: object | string;
            uploadMs: number;
            processingMs: number;
        } | undefined;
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
                    if (size > maxUploadBytes) return fail(413, 'upload_too_large', maxUploadBytes);
                    await file.writeFile(chunk);
                }
            } finally {
                await file.close();
            }
            if (size === 0) return fail(400, 'empty_csv');
            if (controller.signal.aborted) return;

            const processingStartedAt = performance.now();
            const measured = await measureImport(() => runImport(uploadPath, controller.signal));
            const processingMs = Math.round(performance.now() - processingStartedAt);
            const uploadMs = Math.round(processingStartedAt - requestStartedAt);
            const { report, memory } = measured;
            const hasExecutionFailure = report.metrics.chunksFailed > 0
                || report.errors.some((error) => error.stage === 'DB_EXECUTION');
            const status = hasExecutionFailure || report.status === 'FAILED' ? 500 : 200;
            const body = wantsJson ? {
                status: report.status,
                metrics: report.metrics,
                memory,
                errors: report.errors.slice(0, 100).map(({ scope, stage, code, chunkId }) => ({
                    scope, stage, code, chunkId,
                })),
                issues: report.items.filter((item) => item.status !== 'SUCCEEDED').slice(0, 100)
                    .map((item) => ({
                        line: item.sourcePosition?.lineStart.toString(),
                        status: item.status,
                        codes: item.errors?.map((error) => error.code),
                    })),
            } : summarizeImport(measured);
            result = { status, body, uploadMs, processingMs };
        } catch (error) {
            if (error instanceof BatchConfigurationError || error instanceof BatchSourceError) {
                fail(422, 'invalid_csv');
            } else {
                fail(500, 'import_failed');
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
        if (result !== undefined) {
            const { status, body, uploadMs, processingMs } = result;
            const totalMs = Math.round(performance.now() - requestStartedAt);
            const timing = { uploadMs, processingMs, totalMs };
            const seconds = (ms: number) => (ms / 1000).toFixed(3);
            writeResponse(response, status, typeof body === 'string'
                ? body + `Tiempo (s): recepción ${seconds(uploadMs)}, procesamiento ${seconds(processingMs)}, total ${seconds(totalMs)}\n`
                : { ...body, timing });
        }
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
    const maxUploadBytes = Number(process.env.MAX_UPLOAD_BYTES ?? DEFAULT_MAX_UPLOAD_BYTES);
    const port = Number(process.env.PORT ?? 3000);
    const server = createImportServer(
        (path, signal) => importCustomers(path, executor, signal),
        maxUploadBytes,
    );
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
    server.listen(port, '127.0.0.1', () => {
        console.log(`http://127.0.0.1:${port}/customers/import (MAX_UPLOAD_BYTES=${maxUploadBytes})`);
    });
}

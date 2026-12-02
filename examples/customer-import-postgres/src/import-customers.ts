import { executeBatch } from '@tyorm/batch';
import { TransactionError, type BatchDbExecutor, type BatchDbMutationRequest, type DataSource } from '@tyorm/core';
import { Customer, customerBatchSchema, mapCustomer } from './customer.js';

function databaseErrorCode(error: unknown): string | undefined {
    if (error instanceof TransactionError) return databaseErrorCode(error.originalError);
    if (error instanceof AggregateError) {
        for (const cause of error.errors) {
            const code = databaseErrorCode(cause);
            if (code !== undefined) return code;
        }
    }
    if (typeof error === 'object' && error !== null && 'code' in error
        && typeof error.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(error.code)) {
        return error.code;
    }
    return undefined;
}


export function customerBatchExecutor(database: Pick<DataSource, 'transaction'>): BatchDbExecutor {
    return {
        async executeBatchMutation<T>(request: BatchDbMutationRequest<T>) {
            if (request.action !== 'UPSERT' || request.entityName !== customerBatchSchema.entityName) {
                throw new Error('The customer executor accepts customer upserts only.');
            }
            const customers = request.records.map(({ key, values }) => {
                if (key === undefined) throw new Error('Customer upsert requires a key.');
                return mapCustomer(key, values);
            });
            try {
                return await database.transaction(async (transaction) => {
                    const repository = transaction.getRepository(Customer);
                    for (const customer of customers) await repository.save(customer);
                    return { affectedRows: customers.length };
                });
            } catch (error) {
                const code = databaseErrorCode(error);
                if (code === undefined) throw error;
                throw Object.assign(new Error('Customer transaction failed.', { cause: error }), { code });
            }
        },
    };
}

export function importCustomers(path: string, database: BatchDbExecutor, signal?: AbortSignal) {
    return executeBatch({
        source: { type: 'csv', path },
        schema: customerBatchSchema,
        rules: [],
        defaultAction: 'UPSERT',
        chunkSize: 100,
        concurrency: 1,
        errorPolicy: 'FAIL_FAST',
        dispatchers: { database },
        signal,
    });
}

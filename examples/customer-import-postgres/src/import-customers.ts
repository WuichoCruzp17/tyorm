import { executeBatch } from '@tyorm/batch';
import type { BatchDbExecutor, BatchDbMutationRequest, DataSource } from '@tyorm/core';
import { Customer, customerBatchSchema, mapCustomer } from './customer.js';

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
            return database.transaction(async (transaction) => {
                const repository = transaction.getRepository(Customer);
                for (const customer of customers) await repository.save(customer);
                return { affectedRows: customers.length };
            });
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

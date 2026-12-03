import { executeBatch, type BatchDbExecutor, type BatchDbMutationRequest } from '@ferron-engine/batch';
import { TransactionError, type DataSource } from '@tyorm-project/core';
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
                    let affectedRows = 0;
                    let group: Customer[] = [];
                    const keys = new Set<string>();
                    for (const customer of customers) {
                        if (keys.has(customer.customerId)) {
                            affectedRows += await repository.saveMany(group);
                            group = [];
                            keys.clear();
                        }
                        keys.add(customer.customerId);
                        group.push(customer);
                    }
                    affectedRows += await repository.saveMany(group);
                    if (affectedRows !== customers.length) {
                        throw new Error('PostgreSQL did not save all customers in the batch.');
                    }
                    return { affectedRows };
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
        reportMode: 'metrics',
        dispatchers: { database },
        signal,
    });
}

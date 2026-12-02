import assert from 'node:assert/strict';
import test from 'node:test';
import { customerBatchSchema, mapCustomer } from '../src/customer.js';

test('maps the original headers and preserves text and null values', () => {
    assert.deepEqual(customerBatchSchema.primaryKeys, ['Customer Id']);
    assert.equal(customerBatchSchema.columns.length, 12);
    const customer = mapCustomer({ 'Customer Id': '0001' }, {
        Index: 1, 'First Name': 'Ana', 'Last Name': 'López',
        'Phone 1': '+52 222 000 0001', 'Phone 2': '', 'Subscription Date': '2025-04-15',
    });
    assert.equal(customer.customerId, '0001');
    assert.equal(customer.phone1, '+52 222 000 0001');
    assert.equal(customer.phone2, null);
    assert.equal(customer.subscriptionDate, '2025-04-15');
});

test('rejects out-of-range integers and invalid date formats', () => {
    assert.throws(() => mapCustomer({}, { Index: 2147483648 }), /PostgreSQL integer/);
    assert.throws(() => mapCustomer({}, { Index: 1, 'Subscription Date': '15\/04\/2025' }), /YYYY-MM-DD/);
});

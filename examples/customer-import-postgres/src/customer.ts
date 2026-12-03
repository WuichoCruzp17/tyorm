import '@tyorm-project/core/register';
import type { BatchEntitySchema } from '@ferron-engine/batch';
import { Column, Entity, getEntityMetadata, PrimaryKey } from '@tyorm-project/core';

@Entity({ name: 'customers', schema: 'public' })
export class Customer {
    @PrimaryKey({ name: 'customer_id', type: 'string' })
    customerId!: string;

    @Column({ name: 'source_index', type: 'integer' })
    sourceIndex!: number;

    @Column({ name: 'first_name', type: 'string' })
    firstName!: string;

    @Column({ name: 'last_name', type: 'string' })
    lastName!: string;

    @Column({ type: 'string', nullable: true })
    company!: string | null;

    @Column({ type: 'string', nullable: true })
    city!: string | null;

    @Column({ type: 'string', nullable: true })
    country!: string | null;

    @Column({ name: 'phone_1', type: 'string', nullable: true })
    phone1!: string | null;

    @Column({ name: 'phone_2', type: 'string', nullable: true })
    phone2!: string | null;

    @Column({ type: 'string', nullable: true })
    email!: string | null;

    @Column({ name: 'subscription_date', type: 'date', nullable: true })
    subscriptionDate!: string | null;

    @Column({ type: 'string', nullable: true })
    website!: string | null;
}

const csvHeaders: Readonly<Record<keyof Customer, string>> = {
    sourceIndex: 'Index',
    customerId: 'Customer Id',
    firstName: 'First Name',
    lastName: 'Last Name',
    company: 'Company',
    city: 'City',
    country: 'Country',
    phone1: 'Phone 1',
    phone2: 'Phone 2',
    email: 'Email',
    subscriptionDate: 'Subscription Date',
    website: 'Website',
};

function csvHeader(property: string | symbol): string {
    const header: unknown = Reflect.get(csvHeaders, property);
    if (!Object.hasOwn(csvHeaders, property) || typeof header !== 'string') {
        throw new Error('Customer property is missing its CSV header mapping.');
    }
    return header;
}

const metadata = getEntityMetadata(Customer);

export const customerBatchSchema: BatchEntitySchema = {
    entityName: Customer.name,
    tableName: metadata.tableName,
    schema: metadata.schema,
    primaryKeys: metadata.primaryKeys.map((key) => csvHeader(key.propertyKey)),
    columns: [...metadata.primaryKeys, ...metadata.columns].map((column) => {
        const propertyName = csvHeader(column.propertyKey);
        return {
            propertyName,
            columnName: column.columnName,
            dataType: column.type,
            nullable: column.nullable,
            isPrimaryKey: metadata.primaryKeys.some((key) => key.propertyKey === column.propertyKey),
            isGenerated: false,
            updatable: column.updatable,
        };
    }),
};

function requiredText(row: object, property: keyof Customer): string {
    const value: unknown = Reflect.get(row, csvHeaders[property]);
    if (typeof value !== 'string' || value.length === 0) {
        throw new Error('A required customer value is missing.');
    }
    return value;
}

function optionalText(row: object, property: keyof Customer): string | null {
    const value: unknown = Reflect.get(row, csvHeaders[property]);
    if (value === undefined || value === '') return null;
    if (typeof value !== 'string') throw new Error('An optional customer value has an invalid type.');
    return value;
}

export function mapCustomer(key: object, values: unknown): Customer {
    if (typeof values !== 'object' || values === null || Array.isArray(values)) {
        throw new Error('Customer values must be an object.');
    }
    const sourceIndex: unknown = Reflect.get(values, csvHeaders.sourceIndex);
    if (typeof sourceIndex !== 'number' || !Number.isInteger(sourceIndex)
        || sourceIndex < -2147483648 || sourceIndex > 2147483647) {
        throw new Error('Index must fit a PostgreSQL integer.');
    }
    const subscriptionDate = optionalText(values, 'subscriptionDate');
    if (subscriptionDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(subscriptionDate)) {
        throw new Error('Subscription Date must use YYYY-MM-DD.');
    }
    return {
        customerId: requiredText(key, 'customerId'),
        sourceIndex,
        firstName: requiredText(values, 'firstName'),
        lastName: requiredText(values, 'lastName'),
        company: optionalText(values, 'company'),
        city: optionalText(values, 'city'),
        country: optionalText(values, 'country'),
        phone1: optionalText(values, 'phone1'),
        phone2: optionalText(values, 'phone2'),
        email: optionalText(values, 'email'),
        subscriptionDate,
        website: optionalText(values, 'website'),
    };
}

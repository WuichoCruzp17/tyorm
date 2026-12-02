CREATE TABLE public.customers (
    customer_id text PRIMARY KEY,
    source_index integer NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    company text,
    city text,
    country text,
    phone_1 text,
    phone_2 text,
    email text,
    subscription_date date,
    website text
);

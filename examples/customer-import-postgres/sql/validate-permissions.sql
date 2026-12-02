-- Ejecutar conectado a la misma base y con el mismo usuario que usa el ejemplo.
SELECT current_database() AS base,
       session_user AS usuario_conectado,
       current_user AS rol_efectivo;

WITH destino AS (
    SELECT to_regnamespace('public') AS esquema,
           to_regclass('public.customers') AS tabla
),
comprobaciones AS (
    SELECT prueba, permitido
    FROM destino
    CROSS JOIN LATERAL (VALUES
        ('CONNECT en la base actual', has_database_privilege(current_user, current_database(), 'CONNECT')),
        ('Existe el esquema public', esquema IS NOT NULL),
        ('USAGE en el esquema public', has_schema_privilege(current_user, esquema::oid, 'USAGE')),
        ('Existe public.customers', tabla IS NOT NULL),
        ('SELECT en public.customers', has_table_privilege(current_user, tabla::oid, 'SELECT')),
        ('INSERT en public.customers', has_table_privilege(current_user, tabla::oid, 'INSERT')),
        ('UPDATE en public.customers', has_table_privilege(current_user, tabla::oid, 'UPDATE'))
    ) AS resultado(prueba, permitido)
)
SELECT prueba,
       CASE permitido
           WHEN true THEN 'OK'
           WHEN false THEN 'FALTA'
           ELSE 'NO APLICA: objeto ausente'
       END AS estado
FROM comprobaciones;

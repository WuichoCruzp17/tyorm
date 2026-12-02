# Importación de clientes CSV a PostgreSQL

Proyecto TypeScript independiente que expone `POST /customers/import`. Node.js recibe el archivo, TyORM Batch valida y clasifica las filas, y el ejecutor usa Core y el driver PostgreSQL para guardar los clientes.

| Ruta | Responsabilidad |
| --- | --- |
| `src/server.ts` | Entrada HTTP, archivo temporal, cancelación y respuesta HTTP |
| `src/customer.ts` | Entidad, metadatos, encabezados CSV y conversión a propiedades de la entidad |
| `src/import-customers.ts` | Configuración de Batch y ejecutor transaccional inyectado |
| `sql/001-customers.sql` | Creación de la tabla `public.customers` |
| `fixtures/customers.csv` | CSV sintético de ejemplo |
| `tests/` | Pruebas de mapeo, Batch, HTTP y PostgreSQL |

## Instalar en macOS o Linux

Requisitos del ejemplo. Node.js 24, pnpm 10.0.0, Rust y Cargo, herramientas nativas de compilación y un servidor PostgreSQL accesible. Ejecuta los builds en la misma plataforma donde correrá el addon.

Desde la raíz de TyORM:

```bash
pnpm install --frozen-lockfile
cargo fetch --locked
pnpm --filter @tyorm/core build
pnpm --filter @tyorm/postgres build
pnpm --filter @tyorm/batch-csv build
pnpm --filter @tyorm/batch-csv build:ts
pnpm --filter @tyorm/batch build

example_dir="$PWD/examples/customer-import-postgres"
tarball_dir="$(mktemp -d)"
for pkg in packages/core packages/drivers/postgres packages/batch-sources/csv packages/batch; do
  (cd "$pkg" && pnpm pack --pack-destination "$tarball_dir") || exit 1
done
cd "$example_dir"
npm install --no-save --no-package-lock "$tarball_dir"/*.tgz
npm test
```

## Preparar PostgreSQL y ejecutar

Crea una base de datos para el ejemplo y aplica `sql/001-customers.sql` una vez con tu usuario de migraciones. Por ejemplo, desde el proyecto:

```bash
psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -U usuario_migraciones -d customers_demo -f sql/001-customers.sql
```

Configura un usuario de aplicación con permiso de conexión, uso del esquema `public` y permisos `SELECT`, `INSERT` y `UPDATE` sobre `public.customers`. Define las variables `PGDATABASE`, `PGUSER` y `PGPASSWORD` en tu entorno. `PGHOST` y `PGPORT` usan `127.0.0.1` y `5432` por defecto. El servidor HTTP del ejemplo escucha en `127.0.0.1:3000` y permite ajustar `PORT`.

```bash
npm run build
npm start
```

Desde otra terminal, envía el contenido del archivo como cuerpo de la petición:

```bash
curl -sS -X POST http://127.0.0.1:3000/customers/import \
  -H 'Content-Type: text/csv' \
  --data-binary @fixtures/customers.csv
```

Este servidor local demuestra el flujo completo. Si lo integras en tu API, conserva `importCustomers` y el ejecutor, y usa el middleware de autenticación, autorización y carga de archivos de tu aplicación.

## Contrato de importación

- `Customer Id` es una clave de texto. Si ya existe, se actualiza el cliente. Si el mismo ID aparece varias veces, se guarda el último valor procesado con éxito.
- `Index` es un entero PostgreSQL, y `First Name` y `Last Name` son obligatorios. Los campos opcionales vacíos se guardan como `NULL`. `Subscription Date` usa `YYYY-MM-DD`; PostgreSQL verifica la fecha de calendario.
- La carga admite un archivo de hasta 400 MiB por defecto y una importación activa. Define MAX_UPLOAD_BYTES en bytes antes de iniciar el servidor para ajustar el límite. El servidor elimina el archivo temporal al terminar.
- Cada bloque de hasta 100 registros se guarda en una transacción usando `Repository.saveMany` para enviar un upsert parametrizado. Si un identificador se repite dentro del bloque, se ejecutan varias sentencias en la misma transacción para conservar el orden. Si una escritura falla, se revierte el bloque y se detiene el despacho. Los bloques anteriores que hayan confirmado su transacción quedan guardados.
- La respuesta predeterminada es un resumen en texto con el estado, el motivo del fallo y las estadísticas. Envía `Accept: application/json` para obtener métricas y hasta 100 incidencias con líneas y códigos. HTTP 200 puede incluir filas rechazadas. Un fallo de escritura devuelve HTTP 500.

`npm test` ejecuta las pruebas locales. La integración real se activa al definir `CUSTOMER_IMPORT_TEST_DATABASE=customer_import_test` y `CUSTOMER_IMPORT_TEST_PORT`, con `CUSTOMER_IMPORT_TEST_USER` y `CUSTOMER_IMPORT_TEST_PASSWORD` para la cuenta de prueba. Usa una base desechable en `127.0.0.1`, aplica la migración y deja la tabla vacía antes de ejecutar la prueba.

### Medición de memoria

El resumen muestra inicio, pico muestreado y fin en MiB para asignaciones vivas de Rust, heap usado por JavaScript y RSS del proceso. La medición toma muestras cada 100 ms durante Batch, desde que termina la carga HTTP hasta que TypeScript recibe el reporte. El JSON devuelve las mismas mediciones en bytes bajo `memory`. Si ya instalaste el ejemplo, recompila y vuelve a instalar el tarball de Batch para actualizar el addon. Consulta [la metodología de benchmarking](../../packages/batch-sources/csv/docs/BENCHMARKS.md#comparing-csv-ingestion-and-batch-imports).

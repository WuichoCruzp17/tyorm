# Importación de clientes CSV a PostgreSQL

Proyecto TypeScript independiente que expone `POST /customers/import`. Node.js recibe el archivo, Ferron valida y clasifica las filas, y el ejecutor usa Core y el driver PostgreSQL para guardar los clientes.

| Ruta | Responsabilidad |
| --- | --- |
| `src/server.ts` | Entrada HTTP, archivo temporal, cancelación y respuesta HTTP |
| `src/customer.ts` | Entidad, metadatos, encabezados CSV y conversión a propiedades de la entidad |
| `src/import-customers.ts` | Configuración de Batch y ejecutor transaccional inyectado |
| `sql/001-customers.sql` | Creación de la tabla `public.customers` |
| `fixtures/customers.csv` | CSV sintético de ejemplo |
| `tests/` | Pruebas de mapeo, Batch, HTTP y PostgreSQL |

## Instalar con los repositorios locales

Requisitos del ejemplo. Node.js 24, pnpm 10.0.0, Rust y Cargo, herramientas nativas de compilación y un servidor PostgreSQL accesible. Ejecuta los builds en la misma plataforma donde correrá el addon.

El ejemplo usa un tarball local de `@ferron-engine/batch` mientras se prepara su publicación.
Clona Ferron junto a TyORM, de forma que ambos repositorios compartan el mismo
directorio padre. Ejecuta los builds en la plataforma donde correrá el addon.

Desde la raíz de TyORM, en PowerShell:

```powershell
pnpm install --frozen-lockfile
pnpm --filter @tyorm/core build
pnpm --filter @tyorm/postgres build

$example = (Resolve-Path .\examples\customer-import-postgres).Path
Push-Location ..\ferron
pnpm install --frozen-lockfile
pnpm build
pnpm pack --pack-destination $example
Pop-Location

Push-Location .\packages\core
pnpm pack --pack-destination $example
Pop-Location
Push-Location .\packages\drivers\postgres
pnpm pack --pack-destination $example
Pop-Location

Set-Location $example
npm install --no-save --no-package-lock ./tyorm-core-0.1.0.tgz ./tyorm-postgres-0.1.0.tgz
npm test
```

En macOS o Linux, puedes ejecutar las mismas operaciones con estas rutas:

```bash
pnpm install --frozen-lockfile
pnpm --filter @tyorm/core build
pnpm --filter @tyorm/postgres build

example_dir="$PWD/examples/customer-import-postgres"
(cd ../ferron && pnpm install --frozen-lockfile && pnpm build && pnpm pack --pack-destination "$example_dir") || exit 1
for pkg in packages/core packages/drivers/postgres; do
  (cd "$pkg" && pnpm pack --pack-destination "$example_dir") || exit 1
done
cd "$example_dir"
npm install --no-save --no-package-lock ./tyorm-core-0.1.0.tgz ./tyorm-postgres-0.1.0.tgz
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

## Resultados de la prueba de carga

El archivo usado fue **Customers (2 000 000 filas)** de Datablist. El CSV descomprimido medía **349 423 206 bytes (333.24 MiB)** y tenía 12 columnas. Para reproducir la carga, descarga la variante de 2 millones de filas y guárdala como `customers-2000000.csv`. El CSV pequeño de `fixtures/` se usa en las pruebas automatizadas. [Datablist — Download Sample CSV Files](https://www.datablist.com/learn/csv/download-sample-csv-files#customers)

Las ejecuciones manuales anteriores a la migración a Ferron, del 2 de diciembre de 2026, se realizaron en Windows, enviando el CSV mediante `curl.exe` al servidor local con destino PostgreSQL. Se procesó un bloque activo de hasta 100 filas a la vez. Las tres cargas terminaron con `COMPLETED`, **2 000 000 filas leídas y guardadas**, **20 000 bloques correctos**, y cero filas rechazadas, desconocidas o sin despachar.

| Configuración | Tiempo aproximado | Filas/s aproximadas | Pico de RSS muestreado |
| --- | ---: | ---: | ---: |
| `save` por fila y reporte completo | 13 min | 2 560 | — |
| `saveMany` por bloque y reporte completo | 4 min | 8 330 | 4 754.95 MiB |
| `saveMany` por bloque y modo `metrics` | 3 min 20 s | 10 000 | 185.96 MiB |

El guardado por lotes redujo el tiempo observado de 13 a 4 minutos. Al conservar el guardado por lotes y cambiar el reporte a `metrics`, el pico de RSS bajó **96.1 %** y el tiempo observado fue aproximadamente 40 segundos menor. Los tiempos son estimaciones de consola de ejecuciones individuales. No se registraron tiempos separados para la recepción HTTP, Batch y PostgreSQL.

| Medición | `full` con `saveMany` | `metrics` con `saveMany` |
| --- | ---: | ---: |
| Rust, inicio / pico / fin | 0.01 / 4 018.67 / 0.01 MiB | 0.01 / 0.69 / 0.01 MiB |
| Heap de JavaScript, inicio / pico / fin | 7.80 / 1 606.03 / 1 606.03 MiB | 9.42 / 67.81 / 21.58 MiB |
| RSS del proceso, inicio / pico / fin | 72.47 / 4 754.95 / 1 902.29 MiB | 82.00 / 185.96 / 184.69 MiB |

Para ejecutar la misma petición en PowerShell desde el directorio donde descargaste el CSV:

```powershell
curl.exe --show-error --include -H "Content-Type: text/csv" --data-binary "@customers-2000000.csv" "http://127.0.0.1:3000/customers/import"
```

### Pruebas verificadas

- **Guardado por lotes.** Pasaron 314 pruebas de Core, 125 del driver PostgreSQL y 6 del ejemplo en la ejecución focalizada. La integración con un PostgreSQL aislado verificó inserción, actualización por clave repetida y rollback de un bloque con una fecha inválida.
- **Modo de métricas.** Pasaron 7 pruebas Rust, 18 TypeScript de Batch y 3 HTTP del ejemplo. Se verificaron los contadores completos con una mezcla de éxitos, rechazos y fallos, así como el límite de las colecciones de diagnóstico.

### Validación después de migrar a Ferron

El ejemplo se instaló desde cero con los tarballs de Ferron, Core y PostgreSQL
en Windows x64. Pasaron las siete pruebas del ejemplo, incluida la integración
de PostgreSQL con inserción, actualización, claves repetidas y rollback.

En una instancia temporal de PostgreSQL 17 se enviaron **20 000 filas
sintéticas** por HTTP. La respuesta fue `COMPLETED`, con **200 bloques
correctos**, cero rechazos y cero fallos. El tiempo de cliente hasta recibir
y decodificar la respuesta fue **1.684 s**. Los picos muestreados fueron
**0.31 MiB** en asignaciones de Rust, **28.87 MiB** de heap de JavaScript y
**99.75 MiB** de RSS. Esta medición verifica el flujo con Ferron.

La carga posterior con el CSV **Customers de Datablist** confirmó HTTP 200
y estado `COMPLETED`. Se leyeron y guardaron **2 000 000 filas** en
**20 000 bloques**, con cero rechazos, resultados desconocidos, filas sin
despachar y bloques fallidos. Ambas configuraciones de la tabla usan
`saveMany` y `reportMode: 'metrics'`.

| Medición (MiB, inicio / pico muestreado / fin) | Batch en TyORM | Ferron |
| --- | ---: | ---: |
| Asignaciones vivas de Rust | 0.01 / 0.69 / 0.01 | 0.01 / 0.65 / 0.01 |
| Heap de JavaScript | 9.42 / 67.81 / 21.58 | 8.97 / 66.82 / 22.95 |
| RSS del proceso | 82.00 / 185.96 / 184.69 | 76.64 / 184.93 / 182.51 |

La primera ejecución con Ferron tuvo un pico de RSS de **184.93 MiB** y
su duración no quedó registrada.

Una segunda ejecución con Ferron tardó aproximadamente **3 min 16 s**
(**10 204 filas/s**). Guardó las mismas **2 000 000 filas en 20 000 bloques**
correctos, sin rechazos ni fallos.

| Medición (MiB, inicio / pico muestreado / fin) | Segunda ejecución con Ferron |
| --- | ---: |
| Asignaciones vivas de Rust | 0.01 / 0.65 / 0.01 |
| Heap de JavaScript | 8.98 / 67.25 / 33.59 |
| RSS del proceso | 177.01 / 201.29 / 196.29 |

El tiempo estimado fue cuatro segundos menor que los **3 min 20 s** anteriores
a la migración. Es una diferencia observada entre ejecuciones manuales.
La segunda ejecución con Ferron arrancó con un RSS de **177.01 MiB**,
frente a **76.64 MiB** en la primera. Los valores iniciales aportan contexto
para comparar los picos.


## Modos de reporte

El ejemplo configura `reportMode: 'metrics'` en `src/import-customers.ts`. Puedes cambiarlo a `'full'` para comparar ambos modos con el mismo CSV. Los dos mantienen los mismos contadores, reglas de despacho y transacciones.

| Opción | Ventaja | Desventaja |
| --- | --- | --- |
| `full` (predeterminado en Batch) | Permite auditar el resultado de cada fila y bloque. También conserva las respuestas de despachos API exitosos. | El historial crece con el número de registros y se materializa en Rust y JavaScript. Las cargas grandes pueden requerir varios GiB. |
| `metrics` (predeterminado en el ejemplo) | Conserva los totales y una muestra de incidencias. Retiene hasta 100 entradas en cada colección de diagnóstico (`items`, `chunks` y `errors`). | Omite el detalle de filas y bloques exitosos y las respuestas API exitosas. Las incidencias más allá de la muestra solo se reflejan en los contadores correspondientes. |

## Cómo interpretar las métricas

| Métrica | Ventaja | Desventaja o límite |
| --- | --- | --- |
| **Asignaciones vivas de Rust** | Permite seguir la memoria gestionada por el asignador del addon Batch y comprobar si se libera al cerrar la sesión. | Excluye la sobrecarga del asignador y las asignaciones directas de otras bibliotecas nativas. |
| **Heap usado por JavaScript** | Permite detectar acumulación de objetos, como el reporte por fila decodificado en V8. | Excluye memoria nativa y parte de la memoria externa de Node.js. Depende de cuándo se ejecuta el recolector. |
| **RSS del proceso** | Muestra la presión de memoria residente del proceso Node.js completo, con sus módulos nativos. | No atribuye el consumo a un componente. Puede permanecer elevado después de que se liberen asignaciones. |
| **Filas y bloques** | Permiten comprobar el alcance del trabajo, los resultados conocidos y los fallos de despacho. | Una fila guardada puede ser una inserción o una actualización. Los contadores agregados no identifican por sí solos qué fila falló. |
| **Tiempo aproximado y filas/s** | Permiten comparar cuánto tarda la carga completa con el mismo volumen. | El tiempo se estimó manualmente e incluye actividades de varias etapas. No permite atribuir la diferencia a una sola de ellas. |

La memoria se mide al inicio y al fin de Batch y se muestrea cada 100 ms entre ambos puntos. La ventana comienza después de recibir el CSV y termina cuando TypeScript recibe el reporte. La consola muestra MiB. El JSON devuelve bytes en `memory.start`, `memory.peakSampled` y `memory.end`. Las cifras de Rust, V8 y RSS se solapan y los picos breves pueden quedar fuera del muestreo. [Metodología de benchmarking de CSV](../../packages/batch-sources/csv/docs/BENCHMARKS.md#comparing-csv-ingestion-and-batch-imports)

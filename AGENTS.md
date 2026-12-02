# AGENTS.md — TyORM

> Instrucciones para agentes de desarrollo (Codex) que trabajen en el repositorio TyORM.
> Estado documentado: 20 de noviembre de 2026. Este archivo recoge decisiones y resultados comunicados durante el desarrollo; **el repositorio y sus pruebas son la fuente de verdad**. Verificar siempre los archivos reales antes de editar.

## 1. Misión y alcance

TyORM es un ORM en TypeScript inspirado en JPA (Java), diseñado para ser multibase de datos. Debe ofrecer API basada en decoradores y consultas, resolución de relaciones, transacciones robustas y consultas/proyecciones hacia DTO explícitos y proyecciones automáticas (similar a records/DTO en Java). Evitar acoplar el núcleo semántico a PostgreSQL.

**Objetivos acordados:**
- Soporte multibase de datos a través de drivers y dialectos (PostgreSQL es el primer driver implementado).
- API de decoradores modernos TC39 Stage 3 primero; compatibilidad con decoradores legacy en una fase posterior.
- API de consultas y decoradores, ambas.
- Relaciones `ManyToOne`, `OneToMany`, `OneToOne`, `ManyToMany`.
- DTO explícitos y proyecciones automáticas disponibles. La API de consultas tipo records permite reutilizar esquemas de proyección.
- Cambios incrementales, con pruebas y typecheck por cada fase.

## 2. Entorno y organización

- Monorepo **pnpm**, nombre `tyorm`, versiones conocidas `@tyorm/core@0.1.0` y `@tyorm/postgres@0.1.0`.
- Entorno habitual: Windows, PowerShell, VS Code; raíz local del usuario: `C:\Proyectos\Tyorm\tyorm`.
- TypeScript, Node.js, Vitest 4.1.12, Vite 7.3.8, PostgreSQL para integración.
- Paquetes conocidos: `packages/core` y `packages/drivers/postgres` (`@tyorm/postgres`).
- Configuración conocida de `core`: `target: ES2022`, `lib: [ES2022, ESNext.Decorators]`, `experimentalDecorators: false`, `emitDecoratorMetadata: false`; verificar el `tsconfig` actual antes de asumir que permanece igual.
- No crear archivos o rutas por conjetura: buscar la ubicación real y seguir los índices de exportación existentes.

## 3. Reglas obligatorias para Codex

1. **Inspeccionar antes de modificar.** Leer interfaces, contratos, exportaciones, fixtures y pruebas relacionadas. No inventar nombres de propiedades, helpers, decoradores ni rutas.
2. **No romper contratos públicos** ni cambiar arquitectura por conveniencia de una prueba. Proponer migraciones explícitas si son inevitables.
3. **Separar responsabilidades:** `core` valida/normaliza/resuelve consultas y relaciones; cada driver compila SQL y maneja conexiones según su dialecto.
4. **Trabajar por bloques pequeños.** Explicar archivos afectados, motivo, riesgos y pruebas. Preferir diffs mínimos.
5. **Preservar errores originales** en transacciones y respetar los estados de conexión/contexto. No introducir dobles `COMMIT`, `ROLLBACK` indebidos ni rechazos asíncronos sin gestionar.
6. **No concatenar valores de usuario en SQL.** Usar parámetros vinculados (`$1`, `$2`, etc.) y el dialecto para citar identificadores.
7. **No suponer convenciones de claves foráneas.** Obtener columnas físicas desde metadatos resueltos (`joinColumns` / `ResolvedJoinCondition`).
8. **No debilitar validaciones para pasar pruebas.** Corregir fixtures incompletos en vez de permitir relaciones o columnas inexistentes.
9. **No declarar una fase terminada sin ejecutar y registrar sus pruebas.** Distinguir lo implementado, lo observado en pruebas y lo pendiente.
10. **No ejecutar operaciones destructivas** (borrar tablas, migraciones irreversibles, reset de BD, eliminar archivos) sin autorización explícita.
11. **Evitar cambios ajenos a la tarea.** No reescribir todo el compilador, los decoradores o los resolvers si basta un cambio local.
12. **Comunicación en español**, con código TypeScript claro, explicación de decisiones y comandos reproducibles.
13. **Pruebas unitarias por archivo nuevo de implementación.** Añadir un archivo de pruebas unitarias correspondiente a cada archivo de implementación nuevo.

### 3.1 Buenas prácticas de TypeScript

Aplica estos principios como criterios de decisión, no como reglas para añadir capas o abstracciones innecesarias:

- **KISS (Keep It Simple, Stupid):** elige la solución más directa que cumpla el contrato. Prefiere flujo de control claro y funciones pequeñas con una responsabilidad entendible. No introduzcas patrones, genéricos o niveles de indirección sin una necesidad comprobable.
- **DRY (Don't Repeat Yourself):** comparte lógica cuando varias partes expresen la misma regla de negocio o puedan divergir al cambiar. No unifiques código que solo se parece superficialmente; una pequeña duplicación local es mejor que una abstracción confusa.
- **YAGNI (You Aren't Gonna Need It):** implementa únicamente los requisitos actuales. Evita opciones, extensiones, compatibilidad futura, configurabilidad y APIs públicas especulativas.
- **Separación de responsabilidades (SoC):** mantén cada módulo enfocado y deja las reglas en la capa que posee el contexto. En TyORM, Core resuelve semántica y metadatos; los drivers manejan conexiones y particularidades del motor. Usa interfaces en los límites entre componentes, no para cada clase concreta.
- **SOLID:**
  - **S — Responsabilidad única:** cada módulo debe tener un propósito coherente y cambios por una razón principal.
  - **O — Abierto/cerrado:** extiende mediante contratos existentes cuando haya un caso real; no diseñes puntos de extensión hipotéticos.
  - **L — Sustitución de Liskov:** las implementaciones deben respetar las precondiciones, resultados y errores del contrato que sustituyen.
  - **I — Segregación de interfaces:** evita contratos que obliguen a implementar operaciones que el consumidor no necesita.
  - **D — Inversión de dependencias:** las capas de alto nivel dependen de contratos estables en sus límites, no de detalles de un driver concreto.
- **Clean Code:** usa nombres que expresen intención, mantén funciones y tipos legibles, evita efectos secundarios ocultos y elimina código muerto introducido por el cambio. Comentarios solo cuando aclaren una decisión o restricción que el código no haga evidente.

#### Reglas de TypeScript

- Deja que el compilador ayude: conserva `strict` y los chequeos existentes; modela estados y variantes con uniones discriminadas y tipos explícitos en los límites públicos.
- No uses `any` para silenciar errores. Si el dato es externo o no está validado, represéntalo como `unknown` y compruébalo antes de usarlo. No afirmes tipos con casts si una validación o un tipo correcto resuelve el problema.
- Maneja explícitamente `null`, `undefined`, errores y resultados vacíos de acuerdo con el contrato; no los sustituyas por valores por defecto que oculten fallos.
- Prefiere `readonly` para datos que no deban mutar y evita mutaciones compartidas no necesarias. No congeles o clones datos por rutina si el contrato no lo requiere.
- Mantén las APIs públicas pequeñas y coherentes con las exportaciones actuales. Usa los tipos de dominio existentes antes de crear tipos paralelos o conversiones duplicadas.
- Evita funciones de muchas responsabilidades, booleanos cuyo significado no sea claro, números o strings mágicos y dependencias cíclicas. Extrae una constante o helper cuando haga más clara una regla real.
- No añadas comentarios que repitan el código, ni reformatees o renombres código ajeno al cambio.

Antes de terminar, comprueba: ¿la solución es la mínima que satisface el requisito?, ¿cada abstracción elimina una duplicación o acoplamiento real?, ¿los tipos expresan los estados válidos?, ¿los errores siguen siendo visibles?, ¿las pruebas verifican el comportamiento y no detalles internos?

## 4. Arquitectura conocida

### 4.1 Core y metadatos

- Entidades y propiedades mediante decoradores modernos (`@Entity`, `@Column`, `@PrimaryKey`, decoradores de relaciones).
- `getEntityMetadata(Entity)` y `OrmMetadataModel` construyen/registran metadatos consultables por el resolver.
- Metadatos de entidad, columnas, claves primarias y relaciones, incluidos lados propietario/inverso, columnas de unión y, para ManyToMany, tabla intermedia.
- Verificar cómo se construyen `RelationMetadata.isOwningSide`, `RelationMetadata.joinColumns` e `inversePropertyKey` antes de escribir fixtures.

### 4.2 Transacciones

Componentes desarrollados: `TransactionManager`, `TransactionContext` y contexto administrado; seguimiento de operaciones pendientes, errores de consultas, rollback y release. Estados conocidos del gestor: `NOT_STARTED`, `ACTIVE`, `COMMIT_ATTEMPTED`. `TransactionError` conserva `originalError` y, cuando corresponde, errores de rollback/release. La conexión PostgreSQL contempla estado transaccional, liberación, conexión dañada y resultados inciertos de transacción.

**No asumir que operaciones `Promise.all` sobre una conexión PostgreSQL se ejecutan realmente en paralelo.** Mantener pruebas para consultas encoladas y errores SQL dentro de transacciones.

### 4.3 Pipeline de consultas

```text
QueryAst
  -> QueryAstValidator
  -> QueryAstNormalizer
  -> QuerySemanticResolver (OrmMetadataModel)
  -> ResolvedSelectQuery / ResolvedJoinPlan
  -> PostgresSelectCompiler
  -> CompiledQuery { sql, parameters }
```

- `QueryAstValidator` verifica forma de AST, expresiones, predicados, aliases y paginación.
- `QueryAstNormalizer` normaliza y congela nodos de consulta.
- `QuerySemanticResolver` valida entidades/relaciones/propiedades, resuelve alias y columnas físicas, y genera planes JOIN.
- `JoinConditionResolver` genera condiciones de JOIN directos; `JunctionJoinResolver` resuelve ManyToMany; `JunctionAliasGenerator` evita colisiones de alias internos.
- `PostgresSelectCompiler` utiliza `PostgresSqlDialect`, `PostgresCompilationContext`, `PostgresExpressionCompiler` y `PostgresPredicateCompiler`.

## 5. Contratos observados (verificar en el repositorio)

### 5.1 SELECT resuelto

```ts
interface ResolvedQueryAlias {
  readonly alias: string;
  readonly metadata: OrmEntityMetadata;
}
interface ResolvedColumnReference {
  readonly kind: 'resolved-column';
  readonly sourceAlias: string;
  readonly property: string;
  readonly columnName: string;
  readonly tableAlias: string;
}
interface ResolvedJoin {
  readonly kind: 'resolved-join';
  readonly join: QueryJoin;
  readonly source: ResolvedQueryAlias;
  readonly target: ResolvedQueryAlias;
  readonly relationProperty: string | symbol;
  readonly conditions: readonly ResolvedJoinCondition[];
  readonly plan: ResolvedJoinPlan;
}
interface ResolvedSelectQuery {
  readonly kind: 'resolved-select';
  readonly query: SelectQuery;
  readonly aliases: ReadonlyMap<string, ResolvedQueryAlias>;
  readonly columns: readonly ResolvedColumnReference[];
  readonly joins: readonly ResolvedJoin[];
}
```

### 5.2 JOIN resuelto

```ts
interface ResolvedJoinColumn {
  readonly tableAlias: string;
  readonly columnName: string;
}
interface ResolvedJoinCondition {
  readonly kind: 'resolved-join-condition';
  readonly left: ResolvedJoinColumn;
  readonly right: ResolvedJoinColumn;
}
interface ResolvedDirectJoin {
  readonly kind: 'direct';
  readonly conditions: readonly ResolvedJoinCondition[];
}
interface ResolvedJunctionTable {
  readonly name: string;
  readonly schema?: string;
  readonly alias: string;
}
interface ResolvedJunctionJoin {
  readonly kind: 'junction';
  readonly table: ResolvedJunctionTable;
  readonly sourceConditions: readonly ResolvedJoinCondition[];
  readonly targetConditions: readonly ResolvedJoinCondition[];
}
type ResolvedJoinPlan = ResolvedDirectJoin | ResolvedJunctionJoin;
```

`JoinConditionResolver.resolve()`:
- Rechaza ManyToMany directo.
- Si `relation.isOwningSide`, usa `relation.joinColumns`: izquierda `sourceAlias.column.name`, derecha `targetAlias.column.referencedColumnName`.
- Si es lado inverso, busca `relation.inversePropertyKey` en las relaciones de la entidad destino, exige lado propietario y usa columnas invertidas.
- Rechaza relaciones sin columnas de unión.

### 5.3 Decorador ManyToOne

```ts
export interface RelationOptions {
  readonly nullable?: boolean;
  readonly onDelete?: ReferentialAction;
  readonly onUpdate?: ReferentialAction;
}
export function ManyToOne<T extends object>(
  target: RelationTargetFactory<T>,
  inverse?: InverseRelationReference<T>,
  options: RelationOptions = {}
) {
  return createRelationDecorator('many-to-one', target, inverse, options);
}
```

`createRelationDecorator` es un decorador de campo moderno (`ClassFieldDecoratorContext`), registra la declaración mediante `appendDeclaration(metadata, RELATIONS, { propertyKey: context.name, type, target, inverse?, options })`. **No recibe columnas físicas en `RelationOptions`**. Investigar dónde se configuran/generan `joinColumns` antes de asumir nombres por convención.

## 6. Funcionalidad completada / estado observado

### 6.1 Core y PostgreSQL

- Núcleo transaccional y driver PostgreSQL desarrollados y probados en iteraciones anteriores.
- Hubo ejecuciones exitosas de pruebas de `TransactionManager`, `TransactionContext`, `PostgreSQLConnection`, driver de integración, clasificador de errores y transacciones de integración. **Volver a correr suites actuales; los conteos históricos no certifican el estado de la rama presente.**
- Decoradores modernos y contratos de metadatos desarrollados en fases previas; comprobar cobertura y exportaciones actuales.
- Existen resolvers de relaciones directas e intermedias. PostgreSQL compila planes de JOIN directo.

### 6.2 Fase 5.2.2: SELECT PostgreSQL

- SELECT de una/múltiples columnas, DISTINCT, FROM y cita de identificadores: pruebas previamente aprobadas.
- WHERE: comparaciones, `IS NULL`, predicados anidados y parámetros: pruebas aprobadas.
- ORDER BY ASC/DESC y múltiples expresiones: pruebas aprobadas.
- **5.2.2.5 LIMIT/OFFSET: completada y probada.** Usa `context.bindValue` y preserva orden de parámetros con WHERE. `QueryAstValidator` acepta enteros seguros no negativos (`Number.isSafeInteger`), incluidos 0, y rechaza negativos, fraccionarios, NaN, Infinity, strings y enteros fuera de rango.
- La suite `tests/query-ast-validator.pagination.test.ts` (core) terminó con **13 pruebas correctas** después de corregir el fixture para construir el nodo AST de columna directamente (no importar un `column()` inexistente desde `../src/query/ast`).
## 7. Fase 5.2.2.6.1 — INNER JOIN directo completado

El compilador emite los JOIN directos después de FROM a partir de `resolved.joins` y `join.plan.conditions`. Cita los identificadores con el dialecto, combina las condiciones físicas con AND y agrega `join.on` al mismo ON. El contexto compartido vincula los valores de ON antes que los de WHERE y paginación. En esta fase todavía se rechazaban los planes con tabla intermedia.

En el fixture, la propiedad `department` apunta a una entidad con PK física `department_id`. Sin configuración explícita, el resolver infiere `department_department_id` como columna local. Para obtener `department_id` en ambos lados se declara `@JoinColumn({ name: 'department_id', referencedColumnName: 'department_id' })` junto a `@ManyToOne(() => Department)` y se registran ambas entidades en `OrmMetadataModel`.

Se verificaron los metadatos de la relación, el plan directo, el SQL completo, la clave compuesta, el esquema, la selección y ordenación por el alias relacionado, la precedencia de OR, el orden de parámetros y el rechazo de planes con tabla intermedia.

Validación del 19 de noviembre de 2026 con el índice compilado de core regenerado. Ambos typecheck pasaron. Core pasó 258 pruebas en 20 archivos. PostgreSQL pasó 104 pruebas en 8 archivos, incluidas las 26 del compilador SELECT. Se excluyeron las suites de integración con una base de datos.

### 7.1 Fase 5.2.2.6.2 — LEFT JOIN directo y relaciones inversas

El pipeline existente compila `LEFT JOIN` en ambos sentidos de una relación bidireccional `ManyToOne` / `OneToMany`. El fixture usa una clave foránea local `department_fk` y una clave primaria referenciada `department_id` para comprobar la orientación de las columnas.

La prueba de integración confirma que un filtro en `ON` conserva los departamentos sin usuarios o sin usuarios que cumplan el filtro. También confirma que un usuario con clave foránea nula sigue apareciendo en el JOIN propietario.

Validación del 19 de noviembre de 2026. Ambos typecheck pasaron. Core pasó 258 pruebas. PostgreSQL pasó 106 pruebas sin base de datos, incluidas las 28 del compilador SELECT. El caso nuevo de integración pasó contra PostgreSQL. Las demás pruebas de integración quedaron fuera de la ejecución.

### 7.2 Fase 5.2.2.6.3 — ManyToMany en PostgreSQL

El compilador usa el plan de Core para emitir dos cláusulas del mismo tipo (`INNER JOIN` o `LEFT JOIN`). La primera une el origen con la tabla intermedia mediante `sourceConditions`. La segunda une la tabla intermedia con el destino mediante `targetConditions` y agrega `join.on` a su `ON`. El dialecto cita los identificadores, incluidos el esquema y el alias interno de la tabla intermedia.

Validación del 20 de noviembre de 2026. Pasaron ambos typecheck, 258 pruebas de Core y 107 de PostgreSQL sin base de datos, incluidas las 29 del compilador SELECT. Las pruebas nuevas cubren el lado propietario con `INNER JOIN`, el lado inverso con `LEFT JOIN`, clave compuesta, esquema, colisión de alias y orden de parámetros de `ON` y `WHERE`. Las suites de integración con PostgreSQL quedaron fuera de esta ejecución.

### 7.3 Fase 5.2.2.6.4 — Integración de JOIN encadenados

La consulta de integración enlaza `Department.users` (relación inversa directa) y `User.roles` (ManyToMany) en PostgreSQL. Usa tablas temporales en una transacción y comprueba los filtros `ON`, el filtro `WHERE`, el orden de parámetros, `ORDER BY`, LIMIT/OFFSET, la colisión con un alias interno y la unión por clave compuesta. La suite también verifica el rechazo de un alias desconocido y de un parámetro ausente.

Validación del 20 de noviembre de 2026. Pasaron ambos typecheck, 258 pruebas de Core y 110 pruebas de PostgreSQL, incluidas las tres de `chained-joins.integration.test.ts`. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución.

### 7.4 Fase 5.2.2.7 — GROUP BY en PostgreSQL

`SelectQuery.groupBy` es opcional y acepta referencias a columnas de la raíz o de alias de JOIN. Core valida los nodos y los alias, copia y congela la lista, y resuelve las propiedades a columnas físicas. PostgreSQL emite la cláusula después de WHERE y antes de ORDER BY. Una lista vacía omite la cláusula. En esta fase todavía estaban pendientes HAVING y las funciones agregadas.

Validación del 20 de noviembre de 2026. Pasaron ambos typecheck, la comprobación estricta de los archivos de prueba modificados, 262 pruebas de Core y 113 de PostgreSQL. La integración con tablas temporales comprobó que varias filas de una relación ManyToMany se agrupan en una. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución.

### 7.5 Fase 5.2.2.8 — HAVING en PostgreSQL

`SelectQuery.having` reutiliza los predicados de consulta y requiere un GROUP BY con al menos una columna. Core valida los alias, normaliza el predicado y resuelve sus referencias a columnas. PostgreSQL emite HAVING después de GROUP BY y vincula sus parámetros después de WHERE y antes de ORDER BY y la paginación. Las funciones agregadas se incorporaron en la fase 5.2.2.9.

Validación del 20 de noviembre de 2026. Pasaron ambos typecheck, la comprobación estricta de los archivos de prueba modificados, 266 pruebas de Core y 115 de PostgreSQL. La integración con tablas temporales verificó que HAVING conserva o descarta el grupo según el parámetro. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución.

### 7.6 Fase 5.2.2.9 — Funciones agregadas en PostgreSQL

Core expone `count()`, `count(columna)`, `sum(columna)`, `avg(columna)`, `min(columna)` y `max(columna)`. Las expresiones agregadas se admiten en SELECT, HAVING y ORDER BY. HAVING puede operar sobre un grupo global cuando la consulta contiene un agregado. Los agregados sobre columnas usan los nombres físicos resueltos y las proyecciones agregadas admiten un alias. PostgreSQL determina la compatibilidad de tipos y las reglas de agrupación.

Validación del 20 de noviembre de 2026. Pasaron ambos typecheck, la comprobación estricta de los archivos de prueba modificados, 272 pruebas de Core y 116 de PostgreSQL. La integración con tablas temporales comprobó COUNT y SUM sobre una relación ManyToMany y el filtrado por el conteo. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución.

### 7.7 Proyecciones a DTO explícitos

`executeDtoQuery` recibe un ejecutor, un resolvedor, un compilador SQL, una consulta y una proyección. La proyección define un mapa de alias a expresiones y un mapper que construye el DTO. TypeScript infiere los alias y el tipo de retorno del mapper. Los valores de fila se exponen como `unknown` para que el mapper aplique las conversiones y validaciones del DTO. Un alias ausente produce un error y un valor nulo se conserva. PostgreSQL respeta los alias explícitos de columnas y agregados.

Validación del 20 de noviembre de 2026. Pasaron ambos typecheck, la comprobación estricta de las pruebas modificadas, 272 pruebas de Core y 117 de PostgreSQL. La integración construyó una instancia del DTO a partir de una columna con alias y un COUNT de PostgreSQL convertido de string a bigint por el mapper. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución.

### 7.8 Proyecciones automáticas

`executeProjectionQuery` recibe un mapa de alias a expresiones y devuelve un objeto por fila con las claves inferidas de ese mapa. Reutiliza la ejecución y validación de alias de `executeDtoQuery`. Cada propiedad conserva el valor del driver, incluidos los valores nulos, y tiene tipo `unknown`.

Validación del 20 de noviembre de 2026. Pasaron ambos typecheck, la comprobación estricta de las pruebas modificadas, 282 pruebas de Core y 117 de PostgreSQL. La integración verificó una proyección automática con una columna y un agregado. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución.

### 7.9 Consultas estilo record

`defineRecord` declara un esquema reutilizable de campos con una función de validación o conversión por campo. `executeRecordQuery` vincula cada campo a una expresión para la consulta concreta y reutiliza la ejecución de proyecciones. El resultado es un objeto congelado por fila, con los tipos inferidos de las funciones del esquema. La consulta rechaza selecciones adicionales o ausentes antes de compilar.

Validación del 20 de noviembre de 2026. Pasaron ambos typecheck, la comprobación estricta de las pruebas modificadas, 285 pruebas de Core y 117 de PostgreSQL. La integración comprobó la conversión de COUNT a bigint y las pruebas unitarias reutilizaron un esquema con dos selecciones diferentes. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución.

### 7.10 Compatibilidad con decoradores legacy

Los decoradores públicos de entidad, campos y relaciones aceptan tanto la convención Stage 3 como la de TypeScript con `experimentalDecorators: true`. El adaptador legacy crea metadatos propios por clase y reutiliza los contratos y resolvers existentes. Los tipos de columna siguen declarándose en las opciones y la compatibilidad funciona con `emitDecoratorMetadata: false`.

Validación del 20 de noviembre de 2026. Pasaron ambos typecheck, el typecheck de pruebas de Core, 291 pruebas de Core y 117 de PostgreSQL. La suite nueva ejecutó código legacy emitido por TypeScript, resolvió las cuatro relaciones y comprobó la herencia mixta y el rechazo de miembros estáticos y métodos. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución.

## 8. Hoja de ruta siguiente

1. **5.2.2.6.1:** completada y validada según la sección 7.
2. **5.2.2.6.2:** completada y validada según la sección 7.1.
3. **5.2.2.6.3:** completada y validada según la sección 7.2.
4. **5.2.2.6.4:** completada y validada según la sección 7.3.
5. **5.2.2.7:** GROUP BY completado y validado según la sección 7.4. HAVING quedó completado en la **fase 5.2.2.8** según la sección 7.5. Las funciones agregadas quedaron completadas en la **fase 5.2.2.9** según la sección 7.6.
6. DTO explícitos completados y validados según la sección 7.7. Proyecciones automáticas validadas según la sección 7.8. API de consultas tipo records validada según la sección 7.9.
7. Compatibilidad de decoradores legacy completada y validada según la sección 7.10.
8. **Fase 8.1:** arranque, repositorios de lectura, repositorios transaccionales y escritura con save completados.
9. **Segundo motor:** proveedor SQLite de lectura y escritura implementado. El contrato común de DataSource está verificado en SQLite y PostgreSQL.
10. Mantener/regresar a pruebas de integración PostgreSQL, especialmente comportamiento tras errores SQL y consultas pendientes en una transacción.
11. **Fase 8.6:** completada y validada según la sección 8.6.
12. **Fase 8.7:** integraciones PostgreSQL completadas y registradas según la sección 8.7.
13. **Fase 8.8:** validación dinámica de seguridad completada y registrada según la sección 8.8.
14. **Fase 8.9:** revisión de superficie pública y encapsulación completada según la sección 8.9.
15. **Fase 8.10:** implementar el driver de SQL Server conforme a las entregas y criterios de la sección 8.10.
16. **Fase 8.11 (en curso):** implementar y validar el MVP de acciones batch descrito en la sección 8.11. El usuario priorizó su inicio el 1 de diciembre de 2026; es independiente del driver SQL Server.

### 8.1 Próxima fase — DataSource y repositorios

**Objetivo.** Acercar la API de aplicación a `JpaRepository` de Spring Data JPA mediante repositorios tipados por entidad. Las entidades, filtros y repositorios se consumen desde Core. El motor se elige en la configuración de arranque y se instala como dependencia de la aplicación. Referencia de comportamiento: [Spring Data JPA — JpaRepository](https://docs.spring.io/spring-data/jpa/reference/api/java/org/springframework/data/jpa/repository/JpaRepository.html).

**Punto de partida.** `DriverConfig.type` identifica el motor, pero hoy la aplicación instancia `PostgreSQLDriver` y `PostgresSelectCompiler` por separado. `DatabaseDriver` gestiona conexiones y `SqlCompiler` solo acepta `ResolvedSelectQuery`. El pipeline actual resuelve metadatos, claves y relaciones. Las proyecciones devuelven filas, DTO o records mediante APIs específicas. Falta una capa que coordine el arranque, la ejecución y el mapeo de filas a entidades.

| Entrega | Cambios previstos |
| --- | --- |
| **A. Arranque y selección del motor** | Añadir `DataSource` en Core para registrar entidades, construir el modelo y el resolver, inicializar el driver y gestionar su cierre. Definir un contrato de proveedor que entregue driver y compilador compatibles. PostgreSQL implementará ese proveedor. Seleccionar por `type` mediante un mapa explícito de proveedores o cargadores autorizados y admitir un proveedor inyectado para pruebas o extensiones. |
| **B. Repositorios de lectura** | Exponer desde Core un repositorio por entidad registrada mediante `getRepository(Entity)`. Implementar `findById`, `findAll`, `existsById` y `count` sobre el AST de SELECT, el resolver y el compilador actuales. Crear selecciones a partir de metadatos y mapear columnas escalares con alias controlados. Mantener disponibles las API actuales de consultas y proyecciones. |
| **C. Repositorios en transacciones** | Exponer un alcance transaccional que entregue repositorios vinculados a la conexión de esa transacción. Reutilizar `TransactionManager` y su contexto administrado. Las llamadas del alcance deben usar el mismo ejecutor, incluso si el repositorio se solicita varias veces. |
| **D. Escritura y semántica de save** | Diseñar AST y compilación de INSERT, UPDATE y DELETE con parámetros, claves y valores generados. Validar las reglas de escritura de los metadatos. Definir después cuándo `save` inserta o actualiza, qué devuelve, cómo identifica una entidad nueva y qué garantías ofrece ante concurrencia. |

**Distribución de drivers.** La instalación se resuelve con npm o pnpm. El arranque carga únicamente el proveedor seleccionado entre los paquetes instalados y devuelve un error claro si el motor no está soportado o falta su paquete. Core conserva sus contratos independientes de PostgreSQL. Validar la resolución del paquete con una aplicación externa al workspace antes de cerrar la entrega A.

**Decisiones de contrato para la primera implementación.**

- Proponer `null` para `findById` sin coincidencias y una lista vacía para `findAll` sin resultados. Para claves compuestas, usar un objeto por nombre de propiedad y validar cada componente antes de ejecutar. Revisar cómo expresar los tipos de clave en TypeScript: los decoradores registran metadatos en ejecución y la clase por sí sola no distingue qué campos son claves.
- Definir la materialización por separado de los DTO. `EntityTarget` admite constructores abstractos o con argumentos, así que la estrategia debe establecer qué instancias puede crear el repositorio y cómo se registran fábricas cuando hagan falta. Revisar también claves de propiedad de tipo `symbol`, mientras las referencias del AST actual usan nombres de tipo `string`. La primera entrega debe especificar el alcance de las columnas escalares y de la carga de relaciones.
- Definir el tipo de `count` y probarlo con el resultado real del driver. PostgreSQL entrega habitualmente un `COUNT` como cadena; una conversión a `number` necesita validar el rango seguro.
- Validar campos de ordenación con metadatos y definir un orden estable para la paginación. Un resultado paginado con total, al estilo `Page`, requiere un contrato propio. `findAll` con límite y desplazamiento puede devolver una lista en la primera entrega.
- Definir el comportamiento de `DataSource` antes de conectar, después de cerrar y ante fallos durante el arranque. Cada operación fuera de una transacción debe devolver su conexión al pool. Dentro de una transacción, el alcance gestiona la conexión compartida.

**Criterios de aceptación.** Probar arranque, selección y ausencia de proveedor, liberación de conexiones, entidades sin registrar, resultados vacíos, nombres físicos distintos de las propiedades, claves simples y compuestas, paginación y conteos. Verificar repositorios con PostgreSQL real y comprobar aislamiento, commit y rollback de las operaciones transaccionales. Cada archivo nuevo de implementación debe incluir su suite unitaria correspondiente.

#### Entrega A completada — Arranque y selección del motor

`DataSource.connect` registra las entidades y selecciona el cargador del mapa explícito `providers` por `type`. Para PostgreSQL, la configuración puede declarar `postgres: async () => (await import('@tyorm/postgres')).postgresProvider()`. El proveedor crea el driver y su compilador. `DataSource.execute` resuelve y ejecuta un SELECT y libera la conexión. `close` comparte un único cierre del pool y rechaza nuevas ejecuciones desde que comienza.

Validación del 20 de noviembre de 2026. Pasaron el build, ambos typecheck, el chequeo de tipos de pruebas de Core, 296 pruebas de Core y 118 de PostgreSQL. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución. Una aplicación temporal externa al workspace instaló ambos tarballs con npm y ejecutó un SELECT parametrizado en PostgreSQL. El tarball del driver se limitó a los artefactos compilados y al manifiesto.


#### Entrega B completada — Repositorios de lectura

`DataSource.getRepository(Entity)` usa el modelo registrado y el pipeline SELECT existente. `findById` devuelve la entidad o `null`; `existsById` consulta solo la existencia. Las claves simples se pasan como valor y las compuestas como objeto con todas sus propiedades. `findAll` devuelve una lista, acepta orden y paginación y agrega componentes faltantes de la clave primaria como desempate ascendente. `count` devuelve `bigint` para conservar la precisión.

Las consultas hidratan columnas escalares con nombres lógicos de tipo string. El repositorio usa el prototipo de la entidad y conserva valores del driver, incluidos los nulos. La hidratación omite constructores, inicializadores y relaciones. Cada ejecución usa y libera una conexión a través de `DataSource`; el alcance transaccional corresponde a la entrega C.

Validación del 20 de noviembre de 2026. Pasaron el build, ambos typecheck, el chequeo de tipos de las pruebas y 303 pruebas de Core y 119 de PostgreSQL. La integración consultó el catálogo con claves simples y compuestas, paginación, existencia y conteo. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución.


#### Ampliación de la entrega B — Repositorios personalizados

`RepositoryDecorator`, importable como `Repository`, asocia una subclase de `ReadRepository<Entity, Id>` con una entidad registrada. `DataSource.getRepository` devuelve la subclase y conserva el acceso directo por entidad. La exportación existente `Repository` sigue siendo la clase base. Los métodos personalizados pueden usar `this.column` y `findAll({ where })` para conservar la resolución de metadatos, el enlace de parámetros y la hidratación.

Validación del 20 de noviembre de 2026. Pasaron el build, ambos typecheck, el chequeo estricto de las pruebas modificadas, 306 pruebas de Core y 119 de PostgreSQL. La integración ejecutó un método propio y uno heredado. Las otras tres suites de integración de PostgreSQL quedaron fuera de esta ejecución.

#### Entrega C completada — Repositorios en transacciones

`DataSource.transaction(callback, options)` entrega un `TransactionScope` con `getRepository` para entidades registradas y repositorios personalizados. Todos los repositorios del alcance ejecutan sus consultas en el mismo contexto administrado de `TransactionManager`. El contexto cierra el alcance y espera las operaciones en curso antes de finalizar la transacción. Las consultas de repositorios retenidos fuera del alcance se rechazan.

Validación del 23 de noviembre de 2026. Pasaron el build de Core, ambos typecheck, el typecheck de pruebas de Core, 308 pruebas de Core y 139 de PostgreSQL. Las pruebas unitarias comprobaron la conexión compartida, el commit, el rollback ante un error SQL y la liberación. La integración de repositorios confirmó el aislamiento serializable y el modo de solo lectura en PostgreSQL, además de comprobar el rechazo de consultas fuera del alcance y la recuperación tras abortar el callback.

#### Entrega D completada — Escrituras explícitas y save

`DataSource.executeMutation` y `TransactionScope.executeMutation` ejecutan INSERT, UPDATE y DELETE para una entidad registrada. Core resuelve los nombres físicos, valida propiedades de escritura y exige la clave primaria completa para actualizar o borrar. El INSERT aplica los defaults de metadatos y delega las claves generadas a la base de datos. PostgreSQL vincula todos los valores y devuelve las columnas escalares con los nombres lógicos de la entidad. Un proveedor puede seguir soportando solo SELECT; en ese caso ejecutar una mutación produce un error explícito.

Validación del 23 de noviembre de 2026. Pasaron ambos builds y typecheck, el typecheck de pruebas de Core, 310 pruebas de Core y 142 de PostgreSQL. La integración sobre una tabla temporal verificó la clave generada, la visibilidad de la actualización dentro de la transacción, su rollback, el commit del borrado y el resultado vacío al borrar una clave ausente.

`Repository.save(Partial<Entity>)` está disponible en repositorios de entidad y personalizados obtenidos de `DataSource` o de un alcance transaccional. Devuelve una instancia nueva con las columnas escalares persistidas y conserva el objeto de entrada.

- Si la entidad declara claves generadas y todas se omiten, `save` inserta. Si se informa alguna, exige la clave primaria completa y al menos una columna actualizable. Actualiza esa fila y produce un error si ya no existe.
- Para claves asignadas por la aplicación, `save` exige todos los componentes y los valores requeridos por el INSERT. PostgreSQL usa una sola sentencia `INSERT ... ON CONFLICT ... DO UPDATE ... RETURNING`. En caso de conflicto solo aplica los campos actualizables suministrados. Si no se suministra ninguno, PostgreSQL asigna la clave a su mismo valor para devolver la fila, lo que puede activar triggers de UPDATE.
- Las escrituras concurrentes con clave asignada se resuelven por la restricción de clave primaria. Las columnas escritas por ambas operaciones conservan el valor de la última actualización efectiva. El nivel de aislamiento configurado rige la transacción y los errores de serialización se propagan al llamador.

Validación del 23 de noviembre de 2026. Pasaron ambos builds y typecheck, el typecheck de pruebas de Core, 312 pruebas de Core y 143 de PostgreSQL. La integración verificó los dos tipos de clave, la devolución de una entidad nueva, el rollback de un repositorio personalizado y dos guardados de la misma clave desde transacciones concurrentes en READ COMMITTED.

### 8.2 Segundo motor — SQLite

El paquete `@tyorm/sqlite` exporta `sqliteProvider` y usa `node:sqlite` con Node 22.16 o posterior dentro de la rama 22, o Node 24 en adelante. El proveedor se registra en `DataSource` con `sqlite: async () => (await import('@tyorm/sqlite')).sqliteProvider()`. La opción `database` admite una ruta o `:memory:`.

El compilador traduce SELECT, predicados, JOIN directos y de tabla intermedia, agrupación, agregados y paginación. El driver usa una conexión SQLite síncrona y serializa los préstamos para que una transacción mantenga el acceso exclusivo. Admite el aislamiento predeterminado de SQLite o `SERIALIZABLE` y revierte cualquier transacción abierta antes de liberar el préstamo. SQLite admite INSERT, UPDATE y DELETE mediante `executeMutation` y las operaciones de `Repository.save`. El compilador vincula valores, usa `RETURNING` para recuperar las columnas escalares y aplica `ON CONFLICT` con la clave primaria completa para claves asignadas. El driver cuenta las filas devueltas por las mutaciones compiladas.

Validación del 23 de noviembre de 2026 con Node 26.13. Pasaron el build de SQLite, los tres typecheck y 312 pruebas de Core, 143 de PostgreSQL y 6 de SQLite. En SQLite se verificaron la selección del proveedor, las lecturas transaccionales, la espera de otra conexión, el rollback al liberar, la conservación de enteros de 64 bits y la paginación con solo desplazamiento. Las pruebas de escritura en memoria cubren claves generadas, claves compuestas, filas afectadas, commit y rollback.

La suite `provider-parity.integration.test.ts` ejecuta las mismas comprobaciones de DataSource en ambos motores con tablas temporales. Cubre claves compuestas, paginación con orden estable y solo desplazamiento, JOIN directo, parámetros nombrados, GROUP BY/HAVING, claves generadas, UPSERT y commit/rollback. La comprobación del agregado normaliza el tipo devuelto por el driver. Las opciones de aislamiento y los tipos nativos se rigen por cada motor.

Validación del 23 de noviembre de 2026. Pasaron los tres typecheck, el chequeo estricto de la suite compartida y las suites completas con 312 pruebas de Core, 149 en el paquete PostgreSQL (incluidas las seis de paridad) y 6 en el paquete SQLite. Ejecutar solo la paridad con `pnpm --filter @tyorm/postgres exec vitest run --mode test tests/provider-parity.integration.test.ts`.

Validación de distribución del 23 de noviembre de 2026. Se instalaron los tarballs de Core y SQLite con npm sin acceso a la red, en una aplicación temporal externa al monorepo. La aplicación compiló con TypeScript, cargó `@tyorm/core/register` y el proveedor SQLite por importación dinámica, guardó una entidad con clave generada y recuperó el registro tras cerrar y reabrir el archivo. El build de Core incluye ahora la entrada pública `register`. El workspace pasó los tres builds y typecheck, el chequeo estricto de la prueba modificada y 468 pruebas en total, incluidas 7 del paquete SQLite y las seis de paridad.

### MySQL — proveedor y lectura inicial

`@tyorm/mysql` usa `mysql2` (3.24.6 en el lockfile) y conserva la estructura de carpetas de los demás drivers. El proveedor se registra en DataSource con el tipo `mysql`. El primer bloque cubre pool, ejecución parametrizada, transacciones y compilación SELECT. La entrega de escritura incorpora `executeMutation` y `Repository.save` con recuperación de filas por clave primaria. MySQL utiliza la misma conexión y transacción para la escritura y la lectura de la fila. Para claves generadas admite una columna AUTO_INCREMENT. Con claves asignadas intenta insertar y, ante un duplicado, actualiza únicamente si encuentra la clave primaria solicitada. La atomicidad requiere tablas transaccionales, como InnoDB.

Pasaron el build, los cuatro typecheck y la regresión del monorepo. Las cinco pruebas de MySQL, incluida la integración de repositorios dentro de una transacción de solo lectura, pasaron en una instancia aislada de MySQL 8.2.0. La integración se activa con `MYSQL_TEST_DATABASE`. Puede configurarse con `MYSQL_TEST_HOST`, `MYSQL_TEST_PORT`, `MYSQL_TEST_USER` y `MYSQL_TEST_PASSWORD` y ejecutarse con `pnpm --filter @tyorm/mysql test`.

Validación de escrituras. Pasaron los builds de Core y MySQL, los cuatro typecheck y 474 pruebas del monorepo. La integración contra MySQL 8.2.0 cubrió la clave generada, el retorno de filas, el guardado por clave compuesta, el conflicto en una clave única secundaria y el rollback.

Cierre del alcance MySQL. Pasaron los cuatro builds, los cuatro typecheck, el chequeo estricto de las dos suites modificadas y 478 pruebas sin omisiones. La suite de paridad ejecutó nueve casos entre PostgreSQL, SQLite y MySQL. En MySQL 8.2.0 se verificaron dos transacciones READ COMMITTED solapadas sobre la misma clave asignada en InnoDB. La prueba usa la tabla dedicada `tyorm_mysql_concurrent` y limpia únicamente su fila de prueba. Los tarballs de Core y MySQL se instalaron con npm en una aplicación temporal fuera del monorepo. Esa aplicación compiló y verificó carga dinámica del proveedor, generación de clave, lectura y actualización.
### 8.3 Regresión de transacciones PostgreSQL

Validación del 23 de noviembre de 2026. Pasaron los tres typecheck, el chequeo estricto de la suite modificada y 151 pruebas de PostgreSQL. `transaction-context.integration.test.ts` verifica el commit de escrituras que el callback deja pendientes, el orden de los errores SQL 23505 y 25P02, la reversión de una escritura previa y la reutilización de la misma sesión después del rollback. El fixture usa una tabla temporal y un pool con una sola conexión. Durante la suite, `pg` emitió una advertencia de obsolescencia al enviar otra consulta a un cliente ocupado.

Seguimiento de compatibilidad. PostgreSQLConnection serializa consultas, comandos de transacción y liberación por cliente. Un fallo individual conserva su error y permite continuar con el rollback o la liberación. Validación completa del 23 de noviembre de 2026. Pasaron `pnpm build`, `pnpm typecheck` y `pnpm test` con `NODE_OPTIONS=--throw-deprecation`. Pasaron 475 pruebas sin fallos ni omisiones (312 de Core, 156 de PostgreSQL y 7 de SQLite), incluida la integración con pgvector en localhost. La validación se hizo con la versión de pg del lockfile.

### 8.4 Consultas de vectores en PostgreSQL

`@Column({ type: 'vector' })` declara una propiedad vectorial. `vectorDistance` admite L2 y coseno. Core valida los componentes y resuelve la columna física. PostgreSQL vincula el vector como parámetro, usa los operadores de pgvector y delega al motor la comprobación de dimensiones. El proveedor SQLite rechaza esta expresión.

Pasaron el build de Core, los tres typecheck y 312 pruebas de Core, 154 del paquete PostgreSQL y 7 del paquete SQLite. La prueba de vecinos sobre PostgreSQL real quedó omitida porque pgvector no estaba habilitado en la base de pruebas.

Validación de extremo a extremo del 23 de noviembre de 2026. La integración pasó por el driver PostgreSQL de TyORM y `pg` contra un servidor TCP temporal de PGlite con la extensión pgvector 0.8.7. Verificó el orden y la distancia de los vecinos para L2 y coseno, y el error de dimensiones incompatibles. El servidor PostgreSQL local sigue sin la extensión. Para reproducir la prueba con una base que ya tenga pgvector habilitado, configurar sus variables PG y ejecutar `pnpm --filter @tyorm/postgres exec vitest run --mode test tests/vector.integration.test.ts`.

### 8.5 Procedimientos almacenados en MySQL

`MySQLDriver.acquireConnection()` devuelve una conexión MySQL que expone `callProcedure(nombre, parametros, esquema?)`. La llamada vincula los parámetros IN, cita el nombre y el esquema, y devuelve los conjuntos de filas en orden y el recuento final de filas afectadas que informa MySQL. En una transacción iniciada en esa conexión, la llamada comparte la sesión y su cola de operaciones. El llamador libera la conexión al finalizar.

Validación del 23 de noviembre de 2026. Pasaron los cuatro builds y typecheck y 483 pruebas, incluidas dos pruebas nuevas de conexión MySQL. Se omitieron cinco casos de integración y paridad que requieren MYSQL_TEST_DATABASE. La llamada a un procedimiento queda pendiente de validación contra un servidor MySQL.

Validación real completada el 23 de noviembre de 2026. La suite de MySQL pasó 12 pruebas contra MySQL local con `tyorm_test`, incluidas la creación y ejecución de un procedimiento dentro de una transacción y la limpieza del procedimiento. La conexión usa el protocolo textual para DDL de rutinas y conserva `callProcedure` con parámetros vinculados dentro de la cola transaccional.

Ampliación de parámetros de procedimientos. `callProcedure` admite descriptores `{ mode: 'in', value }`, `{ mode: 'out' }` y `{ mode: 'inout', value }`, además de valores directos para IN. Las variables de sesión OUT/INOUT son únicas por llamada, sus valores se recuperan en `outputParameters` por posición y se limpian en la misma conexión. Las pruebas unitarias y de integración MySQL validan OUT e INOUT reales dentro de una transacción.
### Funciones SQL de PostgreSQL

`DataSource.executeFunction` y `TransactionScope.executeFunction` invocan funciones existentes y devuelven sus filas. El compilador PostgreSQL cita el esquema y nombre por separado y vincula los argumentos posicionales mediante parámetros. El contexto administrado conserva la misma conexión durante la transacción. Los proveedores sin ese compilador rechazan la operación.

Validación del 23 de noviembre de 2026. Pasaron los tres builds y typecheck, el chequeo estricto de las pruebas modificadas y las suites con 313 pruebas de Core, 158 de PostgreSQL y 7 de SQLite. La integración en PostgreSQL local verificó el retorno de filas y la reversión de una escritura de la función.

### Procedimientos PostgreSQL con OUT e INOUT

`DataSource.executeProcedure` y `TransactionScope.executeProcedure` ejecutan CALL en PostgreSQL. Los valores de entrada se vinculan y cada marcador `{ mode: 'out' }` ocupa su posición con NULL. PostgreSQL devuelve las salidas nombradas en una fila de `QueryResult.rows`.

Validación del 23 de noviembre de 2026. Pasaron los tres builds y typecheck, el chequeo estricto de las pruebas de PostgreSQL modificadas y 479 pruebas sin omisiones (313 de Core, 159 de PostgreSQL y 7 de SQLite). La integración local verificó dos salidas OUT y la reversión de una escritura dentro del alcance transaccional.

La variante `{ mode: 'inout', value }` vincula el valor inicial y devuelve el actualizado en `rows`. La integración local verificó el valor actualizado junto a dos salidas OUT, en llamadas directas y dentro de una transacción con rollback. Pasaron el build, el typecheck, el chequeo estricto de las pruebas modificadas y las 479 pruebas del workspace.

### 8.6 Fase completada — JOINs de relaciones en SQLite y MySQL

**Objetivo.** Verificar y completar la compatibilidad de las consultas con JOINs de relaciones en los proveedores SQLite y MySQL, usando PostgreSQL como referencia de comportamiento y sin trasladar lógica específica de dialecto a Core.

**Punto de partida.** La inspección del compilador SQLite encontró generación de JOIN directo y mediante tabla intermedia a partir de los planes resueltos por Core. Sin embargo, las pruebas unitarias SQLite no cubren JOINs y la prueba compartida de paridad solo ejerce una relación `ManyToOne` directa; además, esa suite es de integración y queda excluida por defecto. El compilador MySQL debe revisarse en esta fase y su cobertura de relaciones debe establecerse antes de asumir paridad.

**Alcance.**

- Revisar `ManyToOne`, `OneToMany`, `OneToOne` y `ManyToMany`, en lados propietario e inverso cuando corresponda. Para `ManyToMany`, comprobar ambos sentidos de la tabla intermedia.
- Validar `INNER JOIN` y `LEFT JOIN`, claves compuestas, JOINs encadenados, selección de columnas de alias relacionados y filtros en `ON` y `WHERE`.
- Confirmar alias, nombres físicos, identificadores cualificados y el orden de parámetros de `ON`, `WHERE` y paginación en cada dialecto.
- Añadir pruebas focalizadas de compilación y ejecución SQLite en memoria; ampliar las pruebas unitarias de MySQL y las integraciones con MySQL cuando exista un entorno aislado disponible.
- Mantener las reglas semánticas y la resolución de relaciones en Core. No introducir carga automática de relaciones en repositorios como parte de esta fase.

**Criterios de aceptación.** Las pruebas deben cubrir cada forma de relación y su orientación relevante, ambos tipos de JOIN, claves compuestas y consultas encadenadas en SQLite y MySQL. Comparar SQL/resultados con la semántica equivalente de PostgreSQL, verificar que los valores sigan enlazados como parámetros y ejecutar typecheck y suites de cada paquete. Registrar qué integraciones reales se ejecutaron y cuáles quedaron excluidas.

Validación del 24 de noviembre de 2026. La inspección confirmó que los compiladores SQLite y MySQL ya emiten JOINs directos y de tabla intermedia a partir de los planes de Core; no fue necesario modificar su SQL de producción. Se añadieron pruebas para `ManyToOne`, `OneToMany`, `OneToOne` y `ManyToMany`, en ambas orientaciones cuando corresponde, incluyendo claves compuestas, JOINs encadenados, `INNER`/`LEFT`, filtros en `ON` y `WHERE`, y orden de parámetros. Las pruebas SQLite ejecutan consultas reales en memoria. Pasaron los typecheck y 12 pruebas de SQLite, los typecheck y 18 pruebas unitarias de MySQL, las 43 pruebas del compilador SELECT de PostgreSQL y la integración MySQL de relaciones (1 prueba) contra `tyorm_test` usando tablas temporales. La ejecución inicial reveló que Vite expandía el carácter `$` de la contraseña en `.env.test`; la integración pasó al cargarla directamente en el proceso, sin mostrarla ni modificar el archivo. Para ejecuciones futuras, escapar los `$` literales como `\$` en `.env.test`. Las demás integraciones de bases de datos permanecieron excluidas.

### 8.7 Fase completada — Integraciones PostgreSQL

**Objetivo.** Validar el comportamiento integrado del proveedor PostgreSQL en un entorno de pruebas aislado, tomando SQLite y MySQL como referencia de los contratos compartidos sin asumir que sus dialectos son idénticos.

**Alcance.**

- Confirmar independientemente que `tyorm_test` es desechable, que el usuario PostgreSQL de pruebas no es administrativo y que sus grants están limitados a la base de pruebas.
- Provisionar el esquema de pruebas y los permisos limitados mediante [`grant-test-user-permissions.sql`](./packages/drivers/postgres/scripts/grant-test-user-permissions.sql). Antes de ejecutarlo desde pgAdmin Query Tool, conectado como administrador a `tyorm_test`, sustituir `REPLACE_WITH_TEST_ROLE` por el nombre del rol `LOGIN` de pruebas.
- Ejecutar la suite de paridad de proveedores y las integraciones PostgreSQL de transacciones y consultas relevantes, incluidas las relaciones JOIN, únicamente después de verificar el aislamiento.
- Registrar pruebas aprobadas, fallidas y excluidas, la versión del servidor y cualquier limitación del entorno.

**Criterios de aceptación.** Las guardas de Vitest deben aceptar la configuración segura; las suites seleccionadas deben pasar contra PostgreSQL real y usar fixtures temporales o limpieza explícita acotada. No ejecutar contra bases de producción ni cuentas administrativas.

Avance del 24 de noviembre de 2026. La configuración pasó las guardas con `tyorm_test` y un usuario no administrativo. Pasaron `provider-parity.integration.test.ts`, `chained-joins.integration.test.ts` y `transaction-context.integration.test.ts`; en total, 14 pruebas aprobadas. `transaction-manager.integration.test.ts` y `postgresql-driver.integration.test.ts` no iniciaron sus casos: ambas recibieron errores de permisos al crear objetos en la base/esquema de pruebas. Vitest reportó además 24 pruebas omitidas, incluidas las suites bloqueadas y cuatro casos de MySQL no configurados en este entorno. No se modificaron objetos mediante esas dos suites. Antes de repetirlas, provisionar el esquema de pruebas y conceder al usuario solo los permisos necesarios en ese esquema, o mantener esas suites excluidas; no otorgar `CREATE` sobre bases ajenas.

Validación adicional del 24 de noviembre de 2026. Con el esquema `tyorm_test` disponible y los permisos del rol restringidos al esquema, se eliminaron de las dos suites bloqueadas las llamadas redundantes a `CREATE SCHEMA`, que requerían un permiso amplio en la base. Pasaron el typecheck de PostgreSQL, 123 pruebas unitarias y las cinco suites de integración seleccionadas: 34 pruebas aprobadas y 4 omitidas.

Validación de cierre del 24 de noviembre de 2026. Pasaron las ocho suites de integración PostgreSQL: 38 pruebas aprobadas y 4 omitidas (casos MySQL de paridad no configurados en este paquete). El typecheck y las 123 pruebas unitarias de PostgreSQL también pasaron. PostgreSQL reportó versión 17.11. Una consulta de solo lectura confirmó que `test` no es propietario de `tyorm_test`, no tiene atributos administrativos ni permiso `CREATE` en la base; tiene `CONNECT` y permisos `USAGE, CREATE` en `tyorm_test`, sin permiso de creación en otros esquemas de usuario. El usuario confirmó que `tyorm_test` es una base desechable. Se ejecutaron las pruebas con las guardas de integración habilitadas; no se otorgó `CREATE` a nivel de base.

### 8.8 Fase completada — Cierre de validación dinámica de seguridad

**Objetivo.** Completar los puntos pendientes de las secciones 11.4–11.5 y documentar evidencia y riesgos residuales antes de declarar cerrada la validación dinámica.

**Alcance.**

- Verificar de forma independiente el aislamiento y los permisos mínimos de las cuentas PostgreSQL y MySQL de prueba; una variable de confirmación no constituye esa verificación.
- Limitar la cuenta MySQL dedicada mediante [`limit-test-user-permissions.sql`](./packages/drivers/mysql/scripts/limit-test-user-permissions.sql), preparado para la cuenta confirmada `test@localhost`; ejecutarlo como administrador.
- Completar las integraciones PostgreSQL/MySQL autorizadas y una auditoría de avisos de dependencias mediante una fuente aprobada.
- Actualizar la sección 11 con resultados separados, limitaciones, hallazgos confirmados y pendientes.

**Dependencia.** Ejecutar después de la fase 8.7 para incorporar sus resultados PostgreSQL al cierre de seguridad. No declarar certificada la seguridad integral del despliegue.

Inicio del 24 de noviembre de 2026. La parte PostgreSQL quedó verificada en la fase 8.7, incluyendo versión, rol y privilegios efectivos. Pendiente completar la verificación equivalente de MySQL, sus integraciones autorizadas y la auditoría de avisos de dependencias con una fuente aprobada.

Preflight MySQL del 24 de noviembre de 2026. La conexión confirmó la base `tyorm_test`, la cuenta `test@localhost` y MySQL 8.2.0. `SHOW GRANTS` mostró privilegios `SELECT, INSERT, DELETE, CREATE, DROP, INDEX, ALTER, CREATE TEMPORARY TABLES, EXECUTE` en `*.*`, un alcance más amplio del necesario. El usuario confirmó que la cuenta es exclusiva de TyORM y autorizó limitarla. Se preparó el script para conceder permisos de DML, tablas temporales y rutinas solo en `tyorm_test`, y retirar los privilegios globales; queda pendiente ejecutarlo con una cuenta administrativa y verificar los grants efectivos antes de habilitar las integraciones MySQL. La contraseña contenía `$` sin escapar y Vite no la cargaba; se escapó localmente en el `.env.test` ignorado por Git, sin mostrar ni versionar el valor.

Cierre del 24 de noviembre de 2026. El usuario confirmó que `tyorm_test` de MySQL es desechable y exclusiva para pruebas. Después de aplicar el script, `SHOW GRANTS` confirmó solo `USAGE` global y privilegios `SELECT, INSERT, UPDATE, DELETE, CREATE, CREATE TEMPORARY TABLES, EXECUTE, CREATE ROUTINE, ALTER ROUTINE` en `tyorm_test.*`. Pasaron las 22 pruebas MySQL (incluidas las cuatro integraciones), su typecheck y las integraciones contra MySQL 8.2.0. En PostgreSQL 17.11 pasaron las ocho suites de integración en serie: 38 pruebas aprobadas y 4 casos MySQL de paridad omitidos en el paquete PostgreSQL; esos casos se cubrieron con el paquete MySQL. Una consulta de solo lectura confirmó que `test` no es propietario de la base ni tiene atributos administrativos o `CREATE` en la base; sus permisos de escritura quedan en `tyorm_test`.

La auditoría inicial de `pnpm audit` detectó 6 avisos en dependencias de desarrollo. Se actualizaron Vitest a 4.1.12 y Vite a 7.3.8, y se fijó `esbuild` en 0.28.2 mediante override. Vite 7 conserva la transformación de decoradores Stage 3 que requieren las pruebas con Node 24.22.3. La auditoría final no encontró avisos conocidos. Pasaron `pnpm typecheck`, `pnpm build` y `pnpm test`: 466 pruebas unitarias en total. Esta validación cubre los entornos y versiones indicados; no certifica la seguridad de otros despliegues.

### 8.9 Fase completada — Revisión de superficie pública, límites y encapsulación

**Objetivo.** Determinar qué clases y contratos necesitan los consumidores para usar TyORM y cuáles son detalles internos de implementación. Reducir exportaciones y vías de uso accidental de internals sin romper la API soportada, y comprobar que las operaciones que modifican estado no queden accesibles por una vía pública que evada las validaciones, el ciclo de vida o el alcance transaccional previstos.

**Alcance.**

- Inspeccionar las exportaciones de Core y los drivers, los mapas `exports` de cada `package.json`, los archivos de declaraciones generados y los artefactos de distribución. Distinguir API pública documentada, contratos de extensión que deban ser públicos e implementación interna; no inferir que una clase es interna solo por su ubicación o nombre.
- Clasificar clases, funciones y tipos según su necesidad real en los ejemplos, la documentación y los consumidores externos. Para cada símbolo candidato a ocultarse, localizar sus usos y determinar si constituye un contrato de compatibilidad antes de cambiarlo.
- Evaluar constructores y métodos que permitan crear o invocar drivers, conexiones, compiladores, resolvers, modelos de metadatos, contextos transaccionales u otros componentes internos por fuera de los flujos previstos. Mantener pública cualquier extensión que sea intencional y documentada; ocultar únicamente las rutas de acceso que no formen parte del contrato.
- Usar exportaciones de módulos, `package.json#exports`, visibilidad de TypeScript y encapsulación de constructores o miembros donde corresponda. No tratar `private`/`protected` de TypeScript como una barrera de seguridad en tiempo de ejecución ni afirmar que ocultar una clase protege contra código arbitrario que ya se ejecuta dentro del mismo proceso.
- Revisar por separado los límites que sí deben aplicar en tiempo de ejecución: validación de entradas, estado abierto/cerrado, propiedad del alcance transaccional y restricciones de operaciones. No reemplazar esos controles por una API menos visible.
- Para futuras modificaciones de exportaciones o encapsulación en un driver, seguir también el skill [`driver-api-boundaries`](./.github/skills/driver-api-boundaries/SKILL.md).
- Aplicar el skill [`security-phase-gate`](./.github/skills/security-phase-gate/SKILL.md) a la fase: pruebas focalizadas para las rutas públicas y los límites afectados, más build, typecheck y regresión de los paquetes modificados.

**Criterios de aceptación.** Entregar un inventario de símbolos públicos con su clasificación y justificación; confirmar que los consumidores pueden seguir importar y usar la API soportada; verificar que los símbolos internos seleccionados no se exportan por las entradas públicas ni por rutas profundas no autorizadas; y comprobar que los intentos de usar operaciones fuera de su ciclo de vida o alcance siguen fallando explícitamente. Ejecutar pruebas de importación/compilación desde un consumidor externo o fixture equivalente, builds, typecheck y pruebas focalizadas. Registrar incompatibilidades inevitables, limitaciones y cualquier riesgo que no pueda resolverse mediante encapsulación.

Validación del 24 de noviembre de 2026. La revisión de los cuatro puntos de entrada y sus mapas `exports` confirmó que los paquetes solo publican la raíz y, en Core, `./register`; los consumidores no pueden importar rutas internas. Se mantuvieron como API pública los decoradores, AST/builders, DataSource/repositorios, metadatos necesarios para consultas manuales, contratos de drivers/compiladores, transacciones y proveedores. Se retiraron de la raíz de Core `helloTyORM`, `ensureSymbolMetadata`, `getRelationDeclarations`, `ManagedTransactionContext`, sus estados, resolvers/validadores internos y `resolveMutation`; se ocultó `PostgresSqlDialect` del punto de entrada PostgreSQL. `@tyorm/core/register` es ahora la forma documentada de inicializar `Symbol.metadata`. Las pruebas de importación confirmaron que los subpaths internos están bloqueados y que las entradas públicas/register funcionan. Los handles de `DatabaseConnection` y `TransactionManager` se conservaron como API avanzada documentada; conceden capacidad de ejecutar SQL y no son un límite de confianza. No se confirmó una vulnerabilidad explotable; la limitación residual es que el código confiable que recibe un handle puede ejecutar operaciones fuera de las validaciones de `DataSource`.

Pasaron los cuatro typecheck y builds, las pruebas del workspace (467: 313 Core, 124 PostgreSQL, 18 MySQL y 12 SQLite) y los typecheck de las guías Stage 3 y legacy. La primera regresión detectó fixtures que aún importaban `ensureSymbolMetadata` desde la raíz; se migraron al subpath `@tyorm/core/register` y la ejecución final pasó. No se modificaron manifiestos ni lockfiles; no correspondía repetir `pnpm audit` en esta fase. Las integraciones contra bases reales no se ejecutaron porque el cambio afecta exportaciones, no comportamiento de SQL o transacciones.

### 8.10 Próxima fase — Driver de SQL Server

**Objetivo.** Incorporar un proveedor SQL Server consumible desde `DataSource`, reutilizando los contratos de Core y manteniendo en el driver toda la generación de T-SQL y el comportamiento específico del motor. El paquete previsto es `@tyorm/sqlserver`, con proveedor `sqlServerProvider` y tipo de configuración `sqlserver`; confirmar estos nombres contra las convenciones reales al iniciar la implementación.

**Punto de partida.** Core ya proporciona contratos comunes de driver, conexión, proveedor y compilador, además de consultas, transacciones y mutaciones. PostgreSQL, MySQL y SQLite sirven como referencias de estructura y paridad, no como fuentes para copiar particularidades de dialecto. La fase no debe agregar lógica SQL Server a Core salvo que se demuestre que falta un contrato común.

**Entregas incrementales.**

#### 8.10.1 — Diseño, paquete y ciclo de vida

- Revisar los contratos reales de Core y los límites públicos establecidos en la sección 8.9 y el skill [`driver-api-boundaries`](./.github/skills/driver-api-boundaries/SKILL.md).
- Elegir la biblioteca cliente y documentar su versión mínima de Node, compatibilidad con las versiones objetivo de SQL Server/Azure SQL, mantenimiento, tipos de parámetros, pool, transacciones y soporte TLS. Añadir solo dependencias necesarias y revisar avisos de seguridad al modificar manifiestos o lockfile.
- Crear la estructura y los exports mínimos del paquete `@tyorm/sqlserver`; implementar la fábrica del proveedor y conexión/configuración requeridas por `DataSource`, siguiendo el patrón explícito de registro de proveedores sin introducir una carga automática de paquetes en Core.
- Implementar adquisición, ejecución parametrizada, transacciones ligadas a una conexión, liberación/cierre del pool y propagación de errores originales. Definir estados y comportamiento ante fallo de conexión, consulta, rollback y cierre.
- Definir configuración de conexión sin registrar credenciales. Mantener la validación TLS de certificado e identidad del servidor; cualquier opción para aceptar certificados no confiables debe ser explícita y no convertirse en valor predeterminado.

**Criterios de cierre.** Pruebas unitarias de proveedor, configuración, ciclo de vida, parámetros, transacción y errores; typecheck/build del paquete; prueba de consumo mediante `DataSource`. No habilitar integración real hasta confirmar una instancia desechable y una cuenta de prueba con privilegios mínimos.

#### 8.10.2 — Compilación SELECT y relaciones

- Implementar el dialecto T-SQL con corchetes para identificadores, incluidos nombres cualificados y escapado de `]`; mantener todos los valores como parámetros del cliente y nunca interpolarlos en SQL.
- Compilar las expresiones SELECT soportadas por Core: selección/proyección, predicados, aliases, DISTINCT, GROUP BY, HAVING, agregados, ORDER BY y joins directos y de tabla intermedia.
- Resolver la paginación con la sintaxis y restricciones de SQL Server. Probar límite/desplazamiento, cero, desplazamiento sin límite y casos sin orden explícito; cualquier requisito de orden debe conservar el contrato observable de los otros proveedores o quedar documentado como limitación, sin alterar la semántica común en Core para satisfacer un solo dialecto.
- Preservar el orden de enlace de parámetros entre JOIN/ON, WHERE, HAVING, ordenación y paginación. Manejar correctamente alias y nombres físicos, incluyendo identificadores reservados y nombres con caracteres especiales.
- Definir y probar la conversión de tipos de resultados del cliente (incluidos `bigint`, `decimal`, fechas, booleanos/bit, UUID y valores nulos) sin pérdida silenciosa de precisión.
- Rechazar explícitamente las expresiones no soportadas por SQL Server, en vez de emitir SQL incompleto o devolver resultados alternativos.

**Criterios de cierre.** Pruebas unitarias de compilación con SQL y parámetros esperados, pruebas de ejecución contra SQL Server para SELECT y relaciones, y comparación de resultados con la semántica compartida de la suite de paridad. Cubrir INNER/LEFT, relaciones en ambas orientaciones, claves compuestas, JOINs encadenados y filtros ON/WHERE.

#### 8.10.3 — Mutaciones, claves y `Repository.save`

- Compilar INSERT, UPDATE y DELETE con parámetros, nombres físicos, validación de metadatos y requisitos de clave primaria completa.
- Diseñar la recuperación de valores generados y filas afectadas con las capacidades reales de SQL Server, incluyendo claves `IDENTITY` y columnas escalares retornadas. Probar triggers y restricciones de SQL Server que afecten el mecanismo de retorno elegido.
- Implementar `Repository.save` para claves generadas y asignadas, manteniendo el contrato de Core sobre retorno de entidad, columnas actualizables y error cuando una actualización no encuentra fila.
- SQL Server no ofrece `ON CONFLICT` de PostgreSQL. Definir una estrategia de inserción/actualización segura ante concurrencia, probar conflictos en una instancia real bajo el nivel de aislamiento documentado y no asumir que `MERGE` equivale a un UPSERT atómico sin evidencia.
- Verificar rollback, conservación del error original, filas afectadas, claves compuestas, campos nulos/default y precisión de los valores numéricos.

**Criterios de cierre.** Pruebas unitarias del SQL y enlace de parámetros, más integraciones aisladas para claves generadas/asignadas, update/delete, restricciones, commit/rollback y escrituras concurrentes. No usar tablas ni cuentas de producción.

#### 8.10.4 — Rutinas y capacidades específicas

- La ejecución de procedimientos almacenados es requisito de la primera versión utilizable del driver. Implementar `SqlCompiler.compileProcedure` para que `DataSource.executeProcedure` y `TransactionScope.executeProcedure` ejecuten el procedimiento en la conexión correspondiente; dentro de una transacción deben usar la misma conexión y alcance.
- Respetar `ProcedureCall`: argumentos IN como valores y `{ mode: 'out', type }` / `{ mode: 'inout', value, type }` en su posición original. El tipo es portable y usa el tipo lógico de columna de Core, con longitud/precisión/escala opcionales cuando correspondan. Vincular todos los valores como parámetros; validar y citar separadamente esquema y nombre del procedimiento, pues los identificadores no son parámetros.
- Mapear sin pérdida los parámetros OUT/INOUT, los conjuntos de resultados y las filas afectadas del cliente a `QueryResult`. `rows` conserva el primer conjunto; `resultSets` y `outputParameters` son campos opcionales para capacidades que los soporten. Nunca descartar resultados silenciosamente.
- Probar procedimientos sintéticos con parámetros IN, OUT e INOUT, uno y varios conjuntos de resultados según el contrato elegido, errores del procedimiento y llamadas directas y transaccionales con commit/rollback. Confirmar liberación de recursos y preservación del error original.
- Evaluar por separado `compileFunction` y `DataSource.executeFunction` para funciones escalares y tabulares de SQL Server. Implementarlas solo si el contrato común las representa correctamente; en caso contrario, producir un error explícito y documentar la limitación, sin confundir su sintaxis con la ejecución de procedimientos.

**Criterios de cierre.** Pruebas unitarias de compilación y enlace de parámetros, e integración contra procedimientos sintéticos en una base desechable para todos los modos admitidos y el alcance transaccional. La ejecución de procedimientos almacenados no puede diferirse de la primera versión; las funciones pueden quedar fuera únicamente si las llamadas fallan de forma explícita y se documenta el límite.

#### 8.10.5 — Paridad, seguridad y distribución

- Ejecutar la paridad de `DataSource`, repositorios y transacciones entre SQL Server y los proveedores existentes, cubriendo consultas, mutaciones, relaciones, paginación y errores. Registrar las diferencias legítimas del motor sin esconder incompatibilidades.
- Ejecutar integraciones solo tras verificar de forma independiente que la base es aislada y desechable y que la cuenta no es administrativa y tiene permisos mínimos. Usar datos sintéticos, limpieza acotada y TLS verificado cuando corresponda.
- Completar README del driver con instalación, configuración, TLS, proveedor, tipos y limitaciones, comandos de prueba y requisitos de integración; documentar cualquier actualización del README raíz o de Core como parte de la implementación.
- Verificar `typecheck`, build y pruebas del paquete y del workspace; empaquetar el tarball e instalarlo en una aplicación temporal externa al monorepo para comprobar exports, declaraciones, carga del proveedor y una operación real.
- Registrar versiones de Node y SQL Server, pruebas aprobadas/fallidas/omitidas, auditoría de dependencias cuando aplique, limitaciones y riesgos residuales. Seguir `security-phase-gate` y `driver-api-boundaries`.

#### 8.10.6 — Límites y tiempos de espera del pool

**Objetivo.** Completar y validar el control de concurrencia y el retiro de conexiones inactivas de SQL Server, y hacer explícito qué opciones comunes de timeout se aplican. Esta entrega debe distinguir el máximo de conexiones, el tiempo de adquisición, los timeouts de conexión/consulta y el tiempo de inactividad; no son controles intercambiables.

**Punto de partida.** `SqlServerDriver` aplica `pool.max`, `pool.min`, `pool.acquireTimeoutMs` (`acquireTimeoutMillis`) y `pool.idleTimeoutMs` (`idleTimeoutMillis`) a `mssql`. También mapea `driverOptions.connectionTimeoutMs` y `requestTimeoutMs` por separado. Los valores predeterminados documentados son `max: 10`, adquisición/inactividad 30 segundos y conexión/consulta 15 segundos; la validación real de estos límites y su cierre quedó completada en la entrada de cierre de 8.10.6 registrada más abajo.

- Mantener `pool.max` como límite por instancia del pool y validar la espera de solicitudes cuando se alcanza; documentar que el límite no es global entre `DataSource` o procesos.
- Verificar que `pool.idleTimeoutMs` retire conexiones inactivas según el comportamiento de `mssql`, sin interrumpir consultas activas ni conexiones retenidas por transacciones. Documentar el valor predeterminado efectivo de la biblioteca cuando la opción se omite.
- Implementar el comportamiento de `pool.acquireTimeoutMs` solo mediante una opción soportada por la biblioteca y con semántica comprobada. Si `mssql` no ofrece el contrato necesario, rechazar explícitamente una configuración no soportada o definir con claridad la limitación; no ignorar silenciosamente la opción.
- Mantener separados los timeouts de establecimiento de conexión y de ejecución de consultas (`connectionTimeoutMs` y `requestTimeoutMs`); validar valores y errores de expiración sin ocultar el error original ni dejar conexiones/transacciones en estado reutilizable incorrecto.
- Añadir pruebas focalizadas para valores inválidos, configuración efectiva del pool, límite de conexiones, expiración de espera/inactividad cuando sea verificable y cierre/rollback con operaciones pendientes. Ejecutar integración solo contra una instancia desechable verificada.
- Actualizar los README de SQL Server y raíz con las opciones admitidas, defaults comprobados, diferencias y limitaciones. No afirmar compatibilidad con una opción común si el driver no la honra.

**Criterios de cierre.** Las pruebas demuestran el límite y el comportamiento de timeout observables, pasan el typecheck, build y suites SQL Server afectadas, y documentan exactamente qué opciones de Core se respetan. Si una garantía no puede implementarse con `mssql`, el API falla explícitamente ante la opción no soportada y los README explican la alternativa y el límite.

**Criterios globales de aceptación.** El paquete funciona con el `DataSource` público sin acoplar Core a SQL Server; todos los valores se enlazan, los identificadores se citan con el dialecto, el pool y las transacciones respetan el ciclo de vida común, y las capacidades no compatibles fallan explícitamente. Builds, typechecks, suites del paquete, pruebas de paridad y validación de distribución deben pasar. Las integraciones reales omitidas y sus causas se reportan por separado; no declarar el driver completo ni seguro solo por pasar pruebas unitarias.

Avance del 24 de noviembre de 2026. La entrega 8.10.1 quedó implementada con el paquete `@tyorm/sqlserver`, proveedor `sqlServerProvider`, pool del cliente `mssql@12.8.1` y tipos `@types/mssql@12.3.0`. El lockfile resuelve `tedious@20.4.3`, que requiere Node 22; por eso el paquete declara Node `>=22`. La autenticación inicial es SQL Login y TLS cifra y valida certificados por defecto. El driver y la compilación SELECT inicial ya se conectan por `DataSource`; la entrega 8.10.2 sigue en curso.

La compilación actual cita identificadores T-SQL con corchetes, enlaza parámetros con nombres y compila SELECT, filtros, agregados (`COUNT_BIG`), JOIN encadenado directo/intermedio y paginación. Sin orden explícito al paginar emite `ORDER BY (SELECT NULL)`, por lo que el orden no es estable. `executeProcedure` admite por ahora parámetros IN; OUT/INOUT se rechazan explícitamente hasta resolver su mapeo de tipos. La compilación de funciones escalares está disponible. Mutaciones y `Repository.save` aún no están implementados. El README del paquete registra este alcance. La importación Node del paquete construido confirmó los exports de la raíz y el rechazo de subpaths internos.

Validación inicial: `pnpm --filter @tyorm/sqlserver typecheck`, `pnpm --filter @tyorm/sqlserver test` (14 pruebas), `pnpm --filter @tyorm/sqlserver build` y `pnpm -r --if-present typecheck` pasaron. `pnpm -r --if-present build` también pasó para los cinco paquetes. Tras añadir las dependencias, `pnpm audit` reportó “No known vulnerabilities found”. No se ejecutó integración real: falta verificar un SQL Server desechable y una cuenta de prueba de privilegios mínimos. Pendiente completar cobertura de relaciones/tipos en SQL Server real, mutaciones y `save`, OUT/INOUT y conjuntos de resultados de procedimientos, paridad y prueba de distribución externa antes de cerrar la fase.

Avance del 24 de noviembre de 2026 en la entrega 8.10.2. Se amplió `sqlserver-select-compiler.test.ts` a 17 pruebas para cubrir JOIN directo propietario ManyToOne, relaciones OneToOne en ambos sentidos, ManyToMany inverso, selección desde aliases relacionados, claves compuestas y orden de parámetros entre ON, WHERE, HAVING y paginación. Pasaron `pnpm --filter @tyorm/sqlserver test` (17 pruebas en 4 archivos), `pnpm --filter @tyorm/sqlserver typecheck` y `pnpm --filter @tyorm/sqlserver build`. La suite comprueba la compilación, no la ejecución del SQL: integración contra SQL Server real sigue pendiente hasta disponer de una base desechable verificada y una cuenta no administrativa. La entrega 8.10.2 continúa abierta para validar resultados, tipos y relaciones contra el motor real.

Avance del 24 de noviembre de 2026 en la entrega 8.10.3. `SqlServerSelectCompiler.compileMutation` ahora genera INSERT (incluido `DEFAULT VALUES`), UPDATE, DELETE y upsert de claves asignadas mediante `MERGE ... WITH (HOLDLOCK)`. Usa parámetros nombrados y `OUTPUT INSERTED`/`OUTPUT DELETED` para devolver columnas físicas con aliases lógicos; `DataSource.executeMutation` y `Repository.save` ya pasan por este compilador. Pasaron 21 pruebas del paquete en 4 archivos, typecheck y build. El uso de `OUTPUT` sin `INTO` limita actualmente las mutaciones en tablas con triggers habilitados; queda documentado como limitación. No se validaron el SQL, el comportamiento de triggers ni la concurrencia contra un SQL Server real; la entrega sigue abierta hasta resolver y verificar esos casos con una base aislada.

Avance del 24 de noviembre de 2026 en la entrega 8.10.4. Core ahora exige un descriptor de tipo lógico en argumentos OUT/INOUT y `QueryResult` puede conservar `resultSets` y `outputParameters` sin cambiar el significado existente de `rows` (primer conjunto). SQL Server enlaza tipos OUT/INOUT mediante las fábricas `mssql`, conserva todos los conjuntos y ejecuta procedimientos en la conexión transaccional cuando corresponde. README raíz y del driver actualizados. Pasaron `pnpm -r --if-present build`, `pnpm -r --if-present typecheck`, 313 pruebas de Core, 26 de SQL Server, 124 de PostgreSQL, 18 de MySQL y 12 de SQLite. La validación contra SQL Server real sigue pendiente; 8.10.4 no se cierra sin probar procedimientos sintéticos y resultados con una base desechable y cuenta no administrativa. Las entregas 8.10.2 y 8.10.3 también siguen abiertas para sus integraciones reales.

Avance del 30 de noviembre de 2026 en la entrega 8.10.6. `SqlServerDriver` aplica `pool.acquireTimeoutMs` a la opción real `acquireTimeoutMillis` de `mssql@12.8.1` y valida que adquisición e inactividad sean enteros seguros positivos. Cuando se omiten, el comportamiento efectivo continúa siendo el predeterminado comprobado de `mssql` (30 segundos para adquisición e inactividad). Se añadieron pruebas unitarias para el mapeo efectivo y valores inválidos. Pasaron `pnpm --filter @tyorm/sqlserver test` (28 pruebas), `pnpm --filter @tyorm/sqlserver typecheck` y `pnpm --filter @tyorm/sqlserver build`. La entrega no se declara cerrada sin una integración real que confirme límites, espera, inactividad y cierre con una instancia desechable. Las entregas 8.10.2, 8.10.3, 8.10.4 y 8.10.5 permanecen abiertas a falta de SQL Server real y credenciales de una cuenta de pruebas no administrativa.

Reintento de integración del 30 de noviembre de 2026. La cuenta configurada en el `.env.test` ignorado se autenticó mediante ODBC Driver 18 contra `tyorm_test` en `127.0.0.1:1433`; la consulta de permisos confirmó `IS_SRVROLEMEMBER('sysadmin') = 0`, pero `IS_MEMBER('db_owner') = 1`. No es una cuenta de privilegios mínimos, por lo que se mantuvieron deshabilitadas las integraciones (`TYORM_RUN_DB_INTEGRATION=0`) y no se ejecutaron pruebas mutativas. El paquete SQL Server no contiene actualmente archivos `*.integration.test.ts`; las 28 pruebas existentes son unitarias y usan mocks. La conexión y pertenencia a la base quedaron verificadas, pero no se validó todavía el driver `mssql` ni SQL generado contra el motor. Antes de continuar, retirar `db_owner`, conceder solo permisos específicos para una suite sintética de integración y añadir las pruebas reales focalizadas; no declarar completadas 8.10.2–8.10.6.

Reintento del 30 de noviembre de 2026. Se verificó que el login sigue conectado a `tyorm_test` por `127.0.0.1:1433`, no pertenece a `sysadmin` ni a `db_owner`, y `fn_my_permissions` informa solo `AUTHENTICATE`, `CONNECT` y visibilidad de metadatos de claves de cifrado. Se añadió `sqlserver-driver.integration.test.ts`, que comprueba únicamente un SELECT parametrizado y no modifica datos. Al activarla, la conexión del driver `mssql` falló antes de autenticar por el certificado autofirmado del servidor; `NODE_OPTIONS=--use-system-ca` tampoco lo hizo confiable. No se desactivó la validación TLS. Tras restablecer las guardas opt-in a `0`, pasaron las 28 pruebas unitarias; también pasaron `pnpm --filter @tyorm/sqlserver typecheck` y `pnpm --filter @tyorm/sqlserver build`. La prueba real queda bloqueada hasta que el servidor presente un certificado confiable por Node y con identidad coincidente con el host configurado. No se probaron mutaciones, procedimientos ni concurrencia; las entregas 8.10.2–8.10.6 siguen abiertas.

Avance del 1 de diciembre de 2026 en la entrega 8.10.2. Con la cuenta `tyorm_test`, `sysadmin = 0`, `db_owner = 0` y permisos efectivos limitados a `AUTHENTICATE`, `CONNECT` y visibilidad de metadatos, pasó la integración real por `mssql`/TyORM con TLS validado. La prueba cubre un SELECT parametrizado y un SELECT de `DataSource` con INNER JOIN de relación entre `sys.all_objects` y `sys.schemas`, filtro parametrizado y paginación; usa solo catálogos y no modifica objetos. Node necesitó `NODE_OPTIONS=--use-system-ca`, y `localhost` para coincidir con SAN del certificado. Pasaron `pnpm --filter @tyorm/sqlserver test` con 30 pruebas en 5 archivos, `pnpm --filter @tyorm/sqlserver typecheck` y `pnpm --filter @tyorm/sqlserver build`. Las guardas opt-in se restablecieron a `0`. La entrega 8.10.2 sigue abierta: las relaciones en ambas orientaciones, ManyToMany, claves compuestas, JOINs encadenados y los tipos/resultados del motor aún requieren validación real; las entregas 8.10.3–8.10.6 también siguen abiertas para sus criterios de integración.

Validación adicional del 1 de diciembre de 2026. La cuenta de pruebas se autenticó en `tyorm_test` con `sysadmin = 0` y `db_owner = 0`. El CA instalado en el almacén del sistema quedó accesible a Node mediante `NODE_OPTIONS=--use-system-ca`; la primera conexión mostró que `127.0.0.1` no coincidía con la identidad del certificado. Configurando `localhost`, la prueba real `sqlserver-driver.integration.test.ts` pasó con la validación TLS activa y comprobó un SELECT parametrizado, liberación y cierre del pool sin modificar datos. Con las guardas opt-in habilitadas durante la ejecución, pasaron 29 pruebas en 5 archivos, más typecheck y build del paquete. Después se restablecieron `TYORM_RUN_DB_INTEGRATION=0` y `TYORM_TEST_DATABASE_ISOLATED=0`. Se documentó el uso opcional de la CA del sistema. Esto no cierra 8.10.2–8.10.6: faltan integraciones reales para SQL compilado por DataSource, relaciones, mutaciones, procedimientos, concurrencia, límites y timeouts.

Avance del 1 de diciembre de 2026 en las entregas 8.10.2 y 8.10.3. En SQL Server 17.0.1000.7, con `tyorm_test`, `sysadmin = 0`, `db_owner = 0` y permisos de base limitados a `AUTHENTICATE`, `CONNECT` y visibilidad de metadatos, se amplió `sqlserver-driver.integration.test.ts`. La cobertura real de SELECT incluye ManyToOne INNER encadenado a propietario, OneToMany inverso LEFT con filtro ON, ManyToMany LEFT, parámetros y paginación, y unión por clave compuesta de catálogos; `sys.index_columns` no expuso filas en esta base, por lo que esa consulta valida ejecución SQL pero no mapeo de filas compuestas. Para mutaciones se crean tablas globales temporales con nombres aleatorios en `tempdb`, sin objetos persistentes en `tyorm_test`; se verificó que desaparecen al cerrar el pool. Pasaron inserción con IDENTITY, actualización y rollback transaccional, save/upsert de clave compuesta, dos saves concurrentes de la misma clave desde pools distintos, eliminación y recuentos/filas retornadas. Con `NODE_OPTIONS=--use-system-ca` y host `localhost` (SAN coincidente), TLS permaneció validado. `pnpm --filter @tyorm/sqlserver test` pasó 34 pruebas en 5 archivos; también pasaron typecheck y build. Las guardas se restablecieron a `0`; no cambiaron dependencias, así que no se repitió `pnpm audit`. Las entregas 8.10.2 y 8.10.3 siguen abiertas: falta probar la unión compuesta con filas visibles, conversiones de decimal/fecha/boolean/UUID, OneToOne y orientaciones ManyToMany relevantes, restricciones y triggers (`OUTPUT` sigue siendo una limitación), y concurrencia sobre una tabla persistente aislada. Las validaciones reales de procedimientos de 8.10.4 y de límites/espera/inactividad de 8.10.6 siguen pendientes.

Avance adicional del 1 de diciembre de 2026 en 8.10.3. La tabla global temporal de identidad ahora incluye una restricción CHECK y la integración real intenta insertar un valor rechazado: confirma el error SQL Server 547 y que una inserción permitida posterior funciona en el mismo DataSource. El caso se ejecuta en `tempdb` y conserva la limpieza comprobada al cerrar el pool. Con las guardas de integración habilitadas solo en el proceso de prueba, `pnpm --filter @tyorm/sqlserver exec vitest run --mode test tests/sqlserver-driver.integration.test.ts` pasó 6 pruebas. Después, con las guardas en `0`, pasaron las 28 pruebas normales; también pasaron `pnpm --filter @tyorm/sqlserver typecheck`, `pnpm --filter @tyorm/sqlserver build` y `git diff --check`. No se modificó `.env.test` ni cambiaron dependencias. No se probó trigger: SQL Server no permite crear triggers sobre tablas temporales y la cuenta no tiene permisos de DDL sobre tablas persistentes. Se conserva `OUTPUT` sin `INTO` como limitación conocida, sin declarar 8.10.3 cerrada.

Cierre de la entrega 8.10.4 el 1 de diciembre de 2026. En SQL Server 17.0.1000.7, usando la cuenta no administrativa verificada y sin permisos DDL sobre tablas persistentes, la integración crea un procedimiento local temporal y una tabla global temporal en `tempdb`. Ejecuta parámetros IN/OUT/INOUT tipados; valida el primer conjunto en `rows`, dos conjuntos en `resultSets`, valores OUT/INOUT y `affectedRows = 1`. Comprueba error SQL 51000 en llamada directa y transaccional, llamada transaccional confirmada, rollback de la escritura del procedimiento ante un error del callback y llamadas posteriores después de los fallos. El cierre del pool elimina la tabla temporal; no se crean ni modifican objetos persistentes. La integración enfocada pasó 7 pruebas y `pnpm --filter @tyorm/sqlserver test` con las guardas opt-in habilitadas pasó 35 pruebas en 5 archivos. Con las guardas apagadas, la suite normal pasó 28 pruebas en 4 archivos; también pasaron el typecheck y build del paquete. No se modificó `.env.test` ni cambiaron dependencias. Esta evidencia cierra 8.10.4. Las entregas 8.10.2, 8.10.3, 8.10.5 y 8.10.6 siguen abiertas; las pruebas DDL sobre tablas persistentes de 8.10.3 quedan aplazadas por indicación del usuario.

Preparación para pruebas DDL persistentes, 1 de diciembre de 2026. Se añadió `packages/drivers/sqlserver/scripts/grant-test-user-permissions.sql`. El script exige `tyorm_test`, un usuario de base preexistente (el marcador se sustituye por `test` en el entorno actual) y que no pertenezca a roles fijos de privilegio amplio ni tenga permisos directos amplios en la base u otros esquemas. Crea `tyorm_tests` si falta y concede `CREATE TABLE` en la base, `ALTER` solo en ese esquema y DML sobre ese mismo esquema; el permiso `ALTER` permite crear triggers en sus tablas. Es aditivo; no crea logins ni revoca permisos. No se ejecutó: requiere una cuenta administradora y confirmación de los permisos efectivos del principal. Verificar los grants antes de activar esas integraciones.

Preflight de DDL persistente del 1 de diciembre de 2026. La prueba verificó `DB_NAME() = tyorm_test`, `USER_NAME() = test`, `sysadmin = 0`, `db_owner = 0` y `CREATE TABLE = 1`, pero `ALTER`, `SELECT`, `INSERT`, `UPDATE` y `DELETE` en `tyorm_sqlserver_tests` devolvieron 0. La integración se detuvo antes de crear tablas o triggers; no hubo cambios persistentes. Se corrigió el script para retirar `GRANT CREATE TRIGGER` (el DDL de trigger queda cubierto por `ALTER` en el esquema) y se restauró el marcador configurable del usuario. Una consulta de solo lectura posterior confirmó que los grants existentes son sobre el esquema vacío `tyorm_tests`, no `tyorm_sqlserver_tests`; se alinearon el script y la prueba con `tyorm_tests`. En esa ejecución, las otras 7 pruebas de integración pasaron; la suite normal pasó 28 y el typecheck pasó.

Avance del 1 de diciembre de 2026 en precisión decimal, paridad y distribución de SQL Server. Core añade el tipo lógico opcional a cada columna de `ResolvedMutation.returning`; el compilador SQL Server convierte columnas y agregados `decimal` de SELECT, y valores decimales de `OUTPUT`, a `varchar(41)`. Los parámetros OUT/INOUT decimales se enlazan como `nvarchar(41)`. Con SQL Server 17.0.1000.7 y TLS validado, la integración confirmó el valor `12345678901234567890.123456789012345678` exactamente en `Repository.save`, `findById`, `SUM`, `AVG`, OUT y un INOUT que incrementa la última cifra decimal. El acceso avanzado de SQL crudo mediante una conexión adquirida conserva el mapeo numérico de `mssql`; para preservar precisión ahí se debe convertir explícitamente a texto. El README del driver documenta esta limitación.

La suite `provider-parity.integration.test.ts` ahora incluye SQL Server y reutiliza el contrato de repositorios con claves compuestas, paginación, valores SQL-like, JOIN/GROUP BY/HAVING y claves generadas. Con las bases PostgreSQL y SQL Server de pruebas habilitadas pasó la suite de paridad con 12 pruebas aprobadas y 4 omitidas (MySQL no configurado; SQLite se ejecutó). La distribución empaquetó Core y SQL Server con `pnpm pack`, instaló ambos tarballs en un consumidor externo con npm, compiló el consumidor contra las declaraciones distribuidas y ejecutó un SELECT de `DataSource` a `sys.databases` con TLS y certificado/identidad verificados. El intento inicial de instalación offline se bloqueó por una dependencia transitiva ausente de la caché npm; la instalación normal resolvió dependencias sin modificar manifiestos ni lockfile.

Validación: `pnpm -r --if-present typecheck`; `pnpm -r --if-present test` (497 pruebas unitarias: Core 313, PostgreSQL 124, MySQL 18, SQLite 12 y SQL Server 30); integración `sqlserver-driver.integration.test.ts` (12 pruebas); paridad (12 aprobadas, 4 omitidas); builds de Core y SQL Server; y typecheck/ejecución del consumidor externo. No se modificaron manifiestos ni lockfile, por lo que no correspondía repetir `pnpm audit`. La fase 8.10 sigue abierta para los criterios reales pendientes de 8.10.2, 8.10.3, 8.10.5 y 8.10.6; esta validación no certifica el comportamiento de SQL decimal en la API de SQL crudo.

Validación de DDL persistente con triggers, 1 de diciembre de 2026. Se confirmó que `test` usa `tyorm_test`, no pertenece a `sysadmin` ni a `db_owner`, y tiene `CREATE TABLE` en la base y `ALTER`/DML limitados a `tyorm_tests`. La integración creó tablas y un trigger con nombres únicos en ese esquema, y reprodujo el error SQL Server 334 esperado para INSERT, UPDATE y DELETE compilados con `OUTPUT` sin `INTO`; las filas originales y el registro de auditoría permanecieron intactos. `finally` eliminó el trigger y las tablas, y una consulta posterior a `sys.objects` confirmó la limpieza. Con `TYORM_RUN_DB_INTEGRATION=1`, `TYORM_TEST_DATABASE_ISOLATED=1` y `NODE_OPTIONS=--use-system-ca`, `pnpm --filter @tyorm/sqlserver test` pasó 36 pruebas en 5 archivos, incluidas las 8 integraciones; también pasaron `pnpm --filter @tyorm/sqlserver typecheck`, `pnpm --filter @tyorm/sqlserver build` y `git diff --check`. No se cambiaron dependencias ni `.env.test`. Esto valida el comportamiento actual, no resuelve la limitación de `OUTPUT` con triggers; 8.10.3 sigue abierta por las validaciones de concurrencia sobre tablas persistentes y otras diferencias del motor.

Avance de concurrencia persistente en 8.10.3, 1 de diciembre de 2026. Para evitar coordinar sesiones manuales, `sqlserver-driver.integration.test.ts` crea una tabla única en `tyorm_tests` y usa dos `DataSource` con pools independientes para ejecutar `Repository.save` simultáneamente sobre la misma clave asignada. La prueba comprueba que ambas operaciones terminan, queda una sola fila con uno de los valores concurrentes y la tabla se elimina y verifica ausente en `finally`. Pasaron `pnpm --filter @tyorm/sqlserver test` con las guardas habilitadas (37 pruebas en 5 archivos: 9 integraciones y 28 pruebas normales), `pnpm --filter @tyorm/sqlserver typecheck` y `pnpm --filter @tyorm/sqlserver build`. La primera ejecución encontró un argumento incorrecto en el propio test (`findById` de clave simple recibe el valor escalar); se corrigió y la repetición pasó. La limitación de triggers/`OUTPUT` permanece documentada; 8.10.3 no se declara cerrada hasta revisar los casos pendientes de valores/defaults y precisión.

Validación de defaults, nulos y decimal en 8.10.3, 1 de diciembre de 2026. La integración crea una tabla única en `tyorm_tests` sin default físico para `default_text`, guarda una entidad mediante `Repository.save` omitiendo esa propiedad, escribe y recupera `NULL`, y verifica tanto el valor retornado como el decimal exacto `123456789.1234` en `decimal(18,4)` mediante conversión textual en SQL Server. La tabla se elimina en `finally` y se comprueba su ausencia. La suite con integraciones habilitadas pasó 38 pruebas en 5 archivos (10 integraciones y 28 pruebas normales); sin integraciones pasaron 28 pruebas en 4 archivos. También pasaron `pnpm --filter @tyorm/sqlserver typecheck`, `pnpm --filter @tyorm/sqlserver build` y `git diff --check`. No cambiaron dependencias ni configuración. La cobertura confirma este caso de decimal, no exactitud para todo `decimal(38, scale)`; el cliente `mssql` expone decimales como `number`, por lo que la precisión más allá del rango exacto de JavaScript sigue siendo una limitación documentada. 8.10.3 continúa abierta para esa decisión de representación y la limitación conocida de `OUTPUT` con triggers.

Avance de SELECT y relaciones en 8.10.2, 1 de diciembre de 2026. Se añadieron integraciones sobre tablas globales temporales para validar resultados de `bigint` más allá de `Number.MAX_SAFE_INTEGER` (SQL Server los devuelve como strings exactos), `date`/`datetime2` como `Date`, `bit` como booleano, `uniqueidentifier` como string y conservación de `NULL`. Otra integración ejecuta `OneToOne` propietario e inverso, `ManyToMany` propietario e inverso con filtro `ON` en `LEFT JOIN`, y una relación directa de clave compuesta con filas coincidentes; limpia y verifica la eliminación de las siete tablas globales temporales. En SQL Server real, `pnpm --filter @tyorm/sqlserver test` con las guardas opt-in habilitadas pasó 40 pruebas en 5 archivos (12 integraciones y 28 unitarias). También pasaron el typecheck del paquete, el typecheck estricto del archivo de integración, el build y `git diff --check`. Las guardas solo se habilitaron en el proceso de prueba y no se modificaron `.env.test` ni dependencias. 8.10.2 sigue abierta para completar la comparación de paridad y la validación de distribución de 8.10.5; 8.10.3 sigue abierta por la precisión decimal fuera del rango seguro y el uso de `OUTPUT` en tablas con triggers.

Validación y cierre de 8.10.6, 1 de diciembre de 2026. Contra SQL Server 17.0.1000.7 y la cuenta de pruebas no administrativa previamente verificada, cinco casos reales confirmaron: límite `pool.max = 1`, timeout de adquisición de 500 ms y recuperación tras rollback; expiración de una conexión libre con `idleTimeoutMs = 1500` (se comparó `login_time`, porque SQL Server puede reutilizar `@@SPID`); conservación de una conexión retenida por una transacción durante más que el idle timeout; cancelación de una consulta con `requestTimeoutMs = 750` seguida de una consulta correcta; y cierre del pool esperando una lectura activa. Un listener TCP local sin respuesta verificó un `connectionTimeoutMs` real de 500 ms sin contactar un host externo. No se modificaron datos ni objetos persistentes. Se actualizaron README y pruebas unitarias para documentar/verificar defaults, mapeos independientes y valores inválidos. Pasaron los cinco casos de integración focalizados, `pnpm --filter @tyorm/sqlserver test` (30 pruebas), `pnpm --filter @tyorm/sqlserver typecheck`, `pnpm --filter @tyorm/sqlserver build`, typecheck estricto de `sqlserver-driver.integration.test.ts` y `git diff --check`. Las guardas se activaron solo en los procesos de prueba; `.env.test`, dependencias y lockfile no cambiaron, por lo que no correspondía repetir `pnpm audit`. `mssql` cierra el pool sin timeout propio y espera solicitudes/transacciones activas; esa condición quedó documentada. La entrega 8.10.6 queda cerrada.

Cierre de la fase 8.10 como primera versión, 1 de diciembre de 2026. Las validaciones registradas para SELECT/relaciones (8.10.2), mutaciones y `save` (8.10.3), rutinas (8.10.4), paridad/seguridad/distribución (8.10.5) y pool/timeouts (8.10.6) se consideran suficientes para publicar el driver con las limitaciones explícitas. La suite compartida de paridad aprobó 12 casos y omitió 4 escenarios MySQL porque esa base no estaba configurada en el paquete PostgreSQL; esos cuatro no se cuentan como aprobados en esa ejecución. La instalación de los tarballs de Core y SQL Server en un consumidor externo y un SELECT real también pasaron. Esta nota supersede los avances anteriores que todavía marcaban 8.10.2, 8.10.3 o 8.10.5 como abiertas. No se declara soporte para tablas con triggers en mutaciones.

#### Deuda técnica — mutaciones en tablas con triggers de SQL Server

- **Limitación actual:** INSERT, UPDATE, DELETE y `Repository.save` usan `OUTPUT` sin `INTO`. SQL Server devuelve el error 334 si la tabla afectada tiene triggers habilitados; el driver no implementa una ruta alternativa. La integración con tablas aisladas comprobó el rechazo y que los datos/auditoría permanecen sin cambios.
- **Alcance del seguimiento:** analizar una estrategia compatible con triggers (por ejemplo, `OUTPUT INTO`) y su interacción con claves generadas, aliases/columnas retornadas, filas afectadas, triggers con efectos laterales, claves compuestas y el upsert de claves asignadas.
- **Criterio para reabrir:** añadir pruebas unitarias de SQL y pruebas de integración aisladas para INSERT, UPDATE, DELETE y `Repository.save`, incluyendo commit/rollback y confirmación de los valores retornados. Hasta entonces, mantener la limitación explícita en los README y no anunciar compatibilidad con triggers.
- **Limitación distinta:** el SQL crudo por `DatabaseConnection` conserva la conversión decimal del cliente `mssql` a `number`; para alta precisión se debe usar `CONVERT(varchar(...), value)`. Las rutas ORM verificadas preservan los decimales como texto y esta diferencia permanece documentada, no bloquea el cierre de la primera versión.

### 8.11 Fase en curso — Sistema de acciones batch

**Estado.** Priorizada por el usuario el 1 de diciembre de 2026. El paquete `@tyorm/batch` y su crate Rust están en implementación MVP; no declarar completa la fase hasta terminar pruebas, empaquetado y revisión de dependencias. El plan detallado y los criterios pendientes están en [packages/batch/README.md](./packages/batch/README.md) y [batch_pipeline_architecture.md](./packages/batch/batch_pipeline_architecture.md).

**Objetivo.** Procesar conjuntos grandes de registros —por ejemplo, filas leídas desde CSV— y ejecutar acciones de acuerdo con reglas explícitas del caso de uso. Debe contemplar tanto operaciones centralizadas en una base de datos (inserciones y actualizaciones masivas) como el envío de lotes a una API externa.

**Entregas propuestas.**

#### 8.11.1 — Contrato de lotes y selección de acciones

- Definir las entradas, el esquema de validación y la forma en que cada fila o grupo de filas se asigna a una acción. Mantener separada la selección de la acción de su ejecución.
- Acordar cómo se representan resultados y errores por lote y por registro, incluidos registros inválidos, acciones desconocidas y fallos parciales.
- Diseñar procesamiento con límites explícitos de tamaño y concurrencia, backpressure y una estrategia de memoria acotada para entradas grandes. Decidir si CSV será un adaptador opcional o parte de un paquete separado; evitar acoplar la API batch a un formato de archivo si no es necesario.

#### 8.11.2 — Acciones masivas de base de datos

- Definir el contrato entre el procesador batch y Core/drivers para inserciones y actualizaciones masivas; mantener la generación SQL específica de cada motor en su driver.
- Resolver división en fragmentos, límites de parámetros del motor, transacciones, claves y recuentos de filas afectadas.
- Hacer explícita la atomicidad y la política ante errores: lote completo, fragmentos o registros individuales; nunca presentar éxito total cuando hubo resultados parciales.
- Vincular valores como parámetros y probar datos inválidos y valores con caracteres especiales sin alterar la estructura SQL.

#### 8.11.3 — Envíos batch a APIs

- Permitir un transporte o cliente de API inyectado; no incorporar dependencia ni acoplamiento a un proveedor externo específico sin un requisito aprobado.
- Definir tamaño de solicitud, límites de concurrencia, tratamiento de límites de tasa, timeout, cancelación y resultados por elemento.
- Especificar reintentos y recuperación con idempotencia para evitar duplicar acciones tras respuestas inciertas. No reintentar operaciones no idempotentes sin una garantía comprobada.
- Mantener credenciales fuera de los datos batch y de logs; propagar errores de autenticación, transporte y respuesta de forma observable.

#### 8.11.4 — Adaptadores de entrada, recuperación y documentación

- Si CSV se incluye en el alcance aprobado, procesarlo en streaming con validación de encabezados, conversión explícita de tipos y reporte de errores por fila; definir soporte de codificación, delimitadores y campos multilínea a partir de requisitos reales.
- Decidir si hacen falta checkpoints/reanudación y persistencia de estado; incorporarlos solo con semántica definida para operaciones repetidas y fallos parciales.
- Documentar el contrato público, límites configurables, garantías, diferencias entre acciones de base de datos y de API, y ejemplos reproducibles.

**Criterios de aceptación.** Pruebas demuestran selección de acciones por caso, procesamiento acotado de lotes grandes, orden y concurrencia acordados, validación de filas, operaciones masivas parametrizadas, resultados parciales explícitos y manejo seguro de fallos/reintentos. Las pruebas de base de datos usan instancias aisladas y datos sintéticos; los envíos externos se prueban con un transporte controlado. Ninguna integración depende de credenciales reales ni envía datos de prueba a servicios de terceros.

**Avance del 1 de diciembre de 2026 — fase MVP activa.** Se añadió `packages/batch` como crate `tyorm-batch` y paquete `@tyorm/batch`; el motor Rust depende directamente del crate CSV y concentra validación, reglas, clasificación, chunks, control de concurrencia, cancelación cooperativa y resultados. La API TypeScript recibe un `BatchEntitySchema` de Core y usa dispatchers inyectados para Core/API. Se aprobaron las reglas exactas `equals`, `notEquals`, `in`, `notIn`, `exists`, `notExists`, `isEmpty` e `isNotEmpty`; también las semánticas de `CONTINUE_ON_ERROR`, `FAIL_FAST`, AbortSignal, `UNKNOWN` por fallo de chunk y ausencia de retries/atomicidad global/exactly-once. Core ahora expone los contratos batch compartidos.

**Validación conocida y pendientes al registrar este avance.**

- Anteriormente pasaron cinco pruebas unitarias Rust; el addon nativo se compiló en release y el typecheck de TypeScript pasó antes de las últimas modificaciones de métricas y reporte. Esos resultados deben repetirse en el árbol final.
- El comando combinado que iba a reconstruir el addon y ejecutar `test:typescript` fue interrumpido; no hay resultado confirmable de esa suite. No tratarlo como fallo ni como aprobación.
- Pendientes: repetir `cargo fmt --check`, `cargo test -p tyorm-batch` y Clippy; rebuild/typecheck/tests/build del paquete; verificar cancelación con dispatch activo, contabilidad `FAIL_FAST`, protocolo y resultado parcial; ejecutar typecheck/tests pertinentes de Core y regresión workspace; revisar tarball/consumidor externo.
- Cambiaron `Cargo.toml`, `Cargo.lock`, `package.json` y `pnpm-lock.yaml`; `pnpm audit` está pendiente. La regeneración offline informó que el lockfile previo tenía una clave YAML duplicada; inspeccionar el diff generado antes del cierre.
- No se ejecutó integración real con bases de datos. El MVP no asume atomicidad de trabajo, retries, compensaciones ni exactly-once; los límites de transacción siguen en Core/dispatcher.

Validación del 2 de diciembre de 2026. Se corrigió la decodificación de los mensajes JSON de NAPI y se verificó la fase 3 de @tyorm/batch. Pasaron formato Rust, Clippy, build nativo y TypeScript, 5 pruebas Rust y 10 TypeScript de Batch, y typecheck y pruebas del monorepo. Se inspeccionó el lockfile y pnpm audit no reportó vulnerabilidades conocidas. Un consumidor ESM externo en Node.js 24.22.3 para Windows x64 instaló los tarballs, pasó typecheck y procesó un CSV con un dispatcher inyectado. Continúa la fase 4 para endurecimiento y validación de distribución. El MVP sigue sin pruebas de despacho contra bases de datos reales.

Validación de la fase 4 el 2 de diciembre de 2026. Batch detiene nuevas admisiones ante respuestas inválidas del dispatcher y conserva el resultado UNKNOWN del bloque iniciado. Pasaron 5 pruebas Rust y 15 TypeScript de Batch, formato y Clippy, typecheck estricto de pruebas, build, typecheck y regresión del monorepo y pnpm audit. Se inspeccionó el tarball y se verificó la API ESM en una instalación externa nueva con Node.js 24.22.3 sobre Windows x64. Otras plataformas nativas y el despacho contra bases reales siguen pendientes de validación. Las extensiones de fase 5 requieren un contrato acordado.

Fase 5 validada el 2 de diciembre de 2026. La primera versión funcional de Batch incluye startsWith, endsWith y contains. Los patrones distinguen mayúsculas y minúsculas. Un patrón vacío coincide con cualquier campo presente y los campos ausentes no coinciden. Pasaron build nativo y TypeScript, formato Rust, Clippy, typecheck del monorepo, 6 pruebas Rust y 16 TypeScript. Los adaptadores adicionales y el reporte en streaming quedan para versiones futuras. Las escrituras masivas nativas corresponden a Core y los drivers.

## 9. Comandos de validación

Ejecutar desde la raíz del monorepo, confirmando que los scripts existen:

```powershell
pnpm --filter @tyorm/core typecheck
pnpm --filter @tyorm/core exec vitest run --mode test tests/query-ast-validator.pagination.test.ts
pnpm --filter @tyorm/core test
pnpm --filter @tyorm/postgres typecheck
pnpm --filter @tyorm/postgres exec vitest run --mode test tests/postgres-select-compiler.test.ts
pnpm --filter @tyorm/postgres test
pnpm -r --if-present typecheck
pnpm -r --if-present build
pnpm -r --if-present test
```

Las pruebas de integración PostgreSQL pueden requerir `.env.test` y un servidor accesible. No exponer credenciales ni registrar secretos. Verificar scripts de Vitest y configuración de variables antes de diagnosticar pruebas omitidas.

## 10. Forma de trabajo esperada con Codex

Al recibir una tarea:
1. Identificar fase y criterio de aceptación.
2. Leer código real y pruebas existentes; mostrar hallazgos y posibles discrepancias con este documento.
3. Proponer un cambio mínimo y enumerar archivos afectados.
4. Implementar sin introducir API hipotéticas.
5. Ejecutar `typecheck` y pruebas focalizadas, después regresión por paquete cuando sea viable.
6. Reportar resultados exactos (aprobadas, fallidas, omitidas), causas y pendientes.
7. Actualizar este `AGENTS.md` cuando se confirme una nueva fase o cambie una decisión arquitectónica.

### Primera instrucción sugerida para Codex

> Lee `AGENTS.md` y analiza el estado real del monorepo TyORM sin modificar archivos. Enfócate en `PostgresSelectCompiler`, `QuerySemanticResolver`, `JoinConditionResolver`, el ensamblaje de `RelationMetadata.joinColumns` y `tests/postgres-select-compiler.test.ts`. Explica cómo construir un fixture válido `User.department -> Department` con la API existente y cómo cerrar la fase 5.2.2.6.1. Señala cualquier discrepancia entre el documento y el repositorio.

## 11. Plan para validar la seguridad

Aplicar este proceso a cambios de seguridad y revisiones periódicas del monorepo. La revisión debe basarse en código, configuración y pruebas reales; distinguir vulnerabilidades confirmadas de recomendaciones de endurecimiento y no declarar el sistema seguro solo porque pasen las pruebas.

Para cerrar cada fase de implementación, seguir también el flujo proporcional de [security-phase-gate](./.github/skills/security-phase-gate/SKILL.md): ejecutar pruebas focalizadas sobre los límites afectados y revisar dependencias cuando cambien manifiestos/lockfiles, antes de releases y al menos mensualmente. No se requiere repetir una auditoría de dependencias después de cada fase que no las modifique.

### 11.1 Alcance y entorno

1. Revisar Core y todos los drivers (`postgres`, `mysql`, `sqlite`), incluidos ejemplos, manifiestos, lockfile, configuración de pruebas y archivos ignorados.
2. Identificar entradas no confiables, límites de confianza, datos sensibles y operaciones que modifican estado en base de datos.
3. Ejecutar validaciones dinámicas únicamente en bases aisladas y datos sintéticos. No usar credenciales de producción ni correr pruebas destructivas contra bases de datos reales.

### 11.2 Prioridades de revisión estática

- **SQL e identificadores:** confirmar que los valores se vinculan como parámetros y que esquemas, tablas, columnas, aliases y nombres de rutinas se validan o citan con el dialecto correspondiente.
- **Procedimientos almacenados:** revisar parámetros `IN`, `OUT` e `INOUT`, resultados, variables de sesión, limpieza después de errores y serialización en la conexión.
- **Transacciones y recursos:** comprobar preservación de errores originales, rollback, estado de conexiones, liberación del pool y recuperación tras fallos.
- **Configuración y secretos:** buscar credenciales en archivos rastreados, ejemplos, logs y artefactos; verificar `.gitignore` y el contenido de los paquetes distribuidos.
- **TLS:** verificar el cifrado y la autenticación del servidor. En MySQL, si se configura `driverOptions.ssl`, el driver debe mantener la verificación de CA y hostname; los despliegues con bases remotas deben configurar TLS explícitamente. Decidir y documentar por separado si la política del producto exige hacerlo obligatorio para conexiones remotas.

Registrar únicamente hallazgos accionables con evidencia, severidad, confianza, precondiciones e impacto. No reportar como vulnerabilidad una posibilidad sin demostrar cómo se alcanza desde una entrada o configuración real.

### 11.3 Validación con pruebas

- Añadir casos focalizados para entradas con comillas y caracteres especiales, identificadores adversariales, parámetros inválidos y errores de rutinas.
- Confirmar que valores de usuario nunca alteren la estructura del SQL y que los fallos no dejen transacciones, variables de sesión o conexiones en estado inseguro.
- Para TLS, probar un certificado/CA válida y rechazar una CA no confiable o un hostname que no corresponda. No deshabilitar la validación para hacer pasar las pruebas.
- Ejecutar `pnpm typecheck`, `pnpm build` y `pnpm test`, además de las pruebas focalizadas del paquete afectado. Registrar aprobadas, fallidas y omitidas por separado.

Validación TLS MySQL del 23 de noviembre de 2026: OpenSSL confirmó una conexión TLS 1.3 con la CA de prueba y `localhost`, y rechazó un hostname distinto. Una prueba focalizada de TyORM pasó 3 casos: conexión con CA confiable y cipher de sesión presente, rechazo de CA incorrecta y rechazo de hosts IP al exigir verificación de identidad DNS. El servicio MySQL necesitó permiso de lectura para `NT AUTHORITY\NETWORK SERVICE` sobre la carpeta y los tres archivos TLS requeridos; la clave privada de la CA no se compartió con el servicio.

### 11.4 Integraciones, dependencias y distribución

1. Verificar los drivers contra instancias aisladas con permisos mínimos y configuraciones representativas, incluido MySQL con TLS si se modifica conexión o autenticación.
2. Revisar dependencias directas y transitivas con las herramientas de auditoría aprobadas para el entorno, evaluando impacto y versiones efectivamente usadas.
3. Inspeccionar tarballs y artefactos publicados para asegurar que no incluyan `.env`, claves privadas, certificados confidenciales, contraseñas ni datos de pruebas.

Endurecimiento del 23 de noviembre de 2026: las pruebas `*.integration.test.ts` de PostgreSQL y MySQL quedan excluidas por defecto. Para habilitarlas se requiere `TYORM_RUN_DB_INTEGRATION=1`, confirmación explícita `TYORM_TEST_DATABASE_ISOLATED=1`, la base configurada exactamente como `tyorm_test` y un usuario distinto de las cuentas administrativas por defecto. La barrera reduce ejecuciones accidentales, pero no verifica los grants efectivos; sigue recomendándose crear cuentas dedicadas con permisos mínimos limitados a la base desechable.

Validación de fase 11.4: typecheck de PostgreSQL y MySQL aprobados; pasaron 123 pruebas unitarias de PostgreSQL y 14 de MySQL con las integraciones excluidas. Se comprobó que la ejecución optativa rechaza las cuentas administrativas actuales. Los dry-runs de empaquetado de Core y los tres drivers incluyeron solo `dist` y `package.json`; no se encontraron `.env`, PEM, claves privadas, certificados, contraseñas ni datos de prueba en `dist`. No se confirmó una vulnerabilidad en dependencias directas; no se pudo ejecutar auditoría de avisos publicados sin conectividad externa. Las integraciones PostgreSQL/MySQL quedan pendientes hasta configurar usuarios de prueba no administrativos y verificar el aislamiento; la propiedad de las bases y los permisos mínimos no se comprobaron de forma independiente.

Actualización del 24 de noviembre de 2026: se verificaron de forma efectiva los grants de PostgreSQL y MySQL, se ejecutaron las integraciones autorizadas en las bases desechables confirmadas por el usuario y se completó `pnpm audit`. Los 6 avisos de herramientas de desarrollo se resolvieron con las actualizaciones registradas en §8.8; el resultado final fue “No known vulnerabilities found”. Los builds, typechecks y pruebas se aprobaron; los únicos casos omitidos fueron cuatro escenarios MySQL del archivo de paridad PostgreSQL, cubiertos y aprobados en las integraciones MySQL.

### 11.5 Cierre

Priorizar correcciones por severidad y confianza, aplicar cambios quirúrgicos y añadir pruebas de regresión. Repetir las validaciones afectadas y documentar riesgos residuales, limitaciones del análisis y cualquier decisión pendiente. Una revisión estática no sustituye pruebas de integración ni certifica la configuración de cada despliegue.

Cierre de revisión de código y configuración del 23 de noviembre de 2026: las fases 11.1–11.5 quedan cerradas en ese alcance, sin vulnerabilidades confirmadas pendientes. Las pruebas PostgreSQL/MySQL ahora exigen opt-in y rechazan las cuentas administrativas por defecto; pasaron los typecheck y las suites unitarias focalizadas. La validación dinámica completa sigue pendiente: provisionar cuentas dedicadas, verificar de forma independiente que las bases sean desechables y que los grants sean mínimos, ejecutar las integraciones y realizar una auditoría de avisos de dependencias con una fuente aprobada. No declarar certificada la seguridad integral hasta completar esas condiciones.

Actualización del 24 de noviembre de 2026: se completaron las verificaciones dinámicas de los entornos de prueba PostgreSQL 17.11 y MySQL 8.2.0, las integraciones correspondientes y la auditoría de dependencias. Se eliminaron los grants globales del usuario MySQL dedicado y ambos motores quedaron limitados a `tyorm_test`. No quedan avisos conocidos según `pnpm audit`; la seguridad integral de despliegues distintos sigue dependiendo de su configuración real.

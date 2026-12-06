# Etapa 1: Catálogo y terceros — Plan de implementación

> **Para agentes:** REQUIRED SUB-SKILL: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para implementar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** que Productos, Proveedores y Clientes trabajen contra el backend (datos reales por comercio, stock como libro de movimientos) sobre una base con Repository y Unit of Work.

**Arquitectura:** módulos `catalog` (productos y categorías), `inventory` (movimientos de stock) y `parties` (proveedores y clientes), cada uno con `router`, `models`, `schemas`, `service` y `repository`. Los services usan repositorios concretos y un `UnitOfWork` que abre la transacción con el contexto de comercio (RLS). `core/` no importa ningún módulo. El precio de venta se calcula en el backend y se guarda; el cajero recibe una vista restringida del producto sin costo ni márgenes.

**Stack:** igual que la etapa 0 (FastAPI, SQLAlchemy 2 async, Alembic, pytest contra PostgreSQL real; React 19, TanStack Router/Query, openapi-fetch, Vitest). Nuevo en frontend: `decimal.js`, `jsdom` y `@testing-library/react`.

**Spec:** [docs/superpowers/specs/2026-12-06-etapa-1-catalogo-y-terceros-design.md](../specs/2026-12-06-etapa-1-catalogo-y-terceros-design.md) (manda sobre el diseño general en lo que se contradigan). Plan de la etapa anterior: [etapa-0](2026-12-02-etapa-0-fundaciones.md). Deuda previa: [docs/deuda-tecnica-etapa-0.md](../../deuda-tecnica-etapa-0.md).

## Global Constraints

- Prefijo de la API `/api/v1`; `/docs`, `/redoc` y `/openapi.json` no se exponen en producción. `ENVIRONMENT` por defecto es `production`.
- RLS: `ENABLE` y `FORCE ROW LEVEL SECURITY` en toda tabla con `tenant_id`, con la política `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid` (usar `enable_tenant_rls`); `sc_app` no es dueño ni tiene `BYPASSRLS`. Cada tabla nueva tiene prueba de aislamiento (otro comercio no lee, escribe ni borra).
- Permisos verificados en el backend en cada endpoint con `require(...)`: lectura de productos y clientes `catalog.read`; todo lo que escribe, todo lo de proveedores y el historial de stock `catalog.manage`. El cajero **no** da de alta ni edita clientes.
- **El cajero no ve costo, markup, porcentajes de impuestos, stock mínimo/máximo ni proveedor** de un producto. Ordenar o filtrar por esos campos da `400` y ningún error revela sus valores.
- Dinero: `NUMERIC`/`Decimal`, nunca `float`. Costo y precio `NUMERIC(14,4)`; porcentajes `NUMERIC(7,4)`; cantidades `NUMERIC(14,3)`; límite de crédito `NUMERIC(14,2)`.
- Stock: el saldo solo cambia por un movimiento, en la misma transacción y con el producto bloqueado (`FOR UPDATE`). Nunca queda negativo por un ajuste. `stock_movements` no se actualiza ni se borra (`REVOKE UPDATE, DELETE` a `sc_app`).
- Borrado lógico (`deleted_at`) en productos, categorías, proveedores y clientes; los listados y búsquedas no muestran lo borrado; SKU y documentos únicos solo entre no borrados.
- Fórmula de precio (la del modal actual): `precio = (costo + costo × (IVA% + Ganancias% + IIBB% + Otros%) / 100) × (1 + markup% / 100)`, con `Decimal`, redondeo `ROUND_HALF_UP` a 4 decimales. Backend y vista previa del frontend usan los mismos casos de prueba (`contracts/pricing-vectors.json`).
- Estructura: `core/` no importa `app.modules`. Los services no contienen consultas SQLAlchemy; los routers no contienen reglas. Los módulos se hablan por funciones de service; ningún archivo `service.py`, `repository.py` o `models.py` importa el `router.py` de otro módulo. Los errores de negocio son `DomainError` con código estable (formato `{"detail": "<codigo>"}`).
- Búsqueda `q` con `ILIKE` escapando `%`, `_` y `\`. Paginación: `page` ≥ 1, `page_size` 1–200 (50 por defecto).
- Auditoría con `write_audit` en la misma transacción: cambios de costo, markup, impuestos o precio; ajustes de stock; borrados. Los datos personales de clientes no se copian al registro más allá del identificador.
- Todas las marcas de tiempo `timestamptz`; zona de negocio `America/Argentina/Buenos_Aires`. Los logs no contienen contraseñas, tokens ni emails completos.
- Dependencias del backend con `uv`; `ruff check`, `ruff format --check` y `mypy app` limpios. Cada tarea que cambie la API regenera `backend/openapi.json` (`uv run python scripts/export_openapi.py`) y `src/api/schema.d.ts` (`pnpm gen:api`) y los commitea.
- **Entorno (verificado 2026-12-06):** `uv`, Docker y `psql` instalados. `pnpm` no está en el `PATH`: `export PATH="$HOME/.nvm/versions/node/v24.19.0/bin:$PATH"`. Puertos: PostgreSQL 5440, API 8100, frontend 3000; no reutilizar los Postgres de 5432/5433. Para los tests del backend: `docker compose up -d db`.
- Frontend: los archivos que se toquen quedan sin errores de `tsc` ni `eslint`; el total de `tsc` (87 al cerrar la etapa 0) no sube. Los commits terminan con la línea `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Fuera de alcance: cuenta corriente y "total de compras" de clientes, órdenes de compra, calculadora, facturación, importación masiva, imágenes, códigos de barras, variantes, listas de precios, múltiples depósitos, calificación de proveedores.

## Review Focus

Condiciones que el spec implica y ninguna tarea cubriría sola; cada una tiene su prueba en la tarea indicada.

1. **Fugas indirectas del costo al cajero:** ordenar o filtrar por campos ocultos, el filtro de nivel de stock (revela `min_stock`), mensajes de error, historial de stock, JSON crudo de listas y detalle — Tasks 5, 6 y 7.
2. **Dos ajustes de stock simultáneos** sobre el mismo producto (uno solo puede dejar el saldo no negativo; 20 entradas simultáneas suman 20) y saldo siempre igual a la suma de movimientos — Task 6.
3. **Precio distinto entre backend y vista previa** por redondeo en el borde (`x.xxxx5`) o por `float` — Tasks 3 y 8.
4. **SKU o documento repetido:** tras un borrado lógico se puede reutilizar; entre comercios distintos no choca; dentro del mismo comercio da `409` con código estable — Tasks 4 y 5.
5. **Texto de búsqueda hostil:** `q="%"`, `q="_"`, `q` de 10 000 caracteres, `page_size=0` y `page_size=100000` no devuelven todo, no rompen y no cuelgan la base — Tasks 2, 4 y 5.
6. **Lo borrado o inactivo:** no aparece en listas ni búsquedas, no admite movimientos de stock, y borrar un proveedor con productos o una categoría con productos da `409` — Tasks 4, 5 y 6.

---

### Task 1: Deuda previa y desacople de `core/`

**Files:**
- Modify: `backend/app/core/audit.py` (pasa a definir el modelo `AuditLog` y `write_audit`), `backend/app/modules/identity/models.py` (sin `AuditLog`), `backend/app/core/permissions.py`, `backend/app/core/db.py`, `backend/app/modules/identity/{router,service}.py`, imports en `backend/app/cli.py`, `backend/alembic/env.py` y `backend/tests/`
- Create: `backend/app/modules/identity/deps.py` (recibe `Principal`, `get_principal`, `require`, `get_tenant_db`, `TenantDB` desde `core/deps.py`, que se elimina), `backend/alembic/versions/0003_admin_sequences.py`, `backend/tests/core/test_architecture.py`
- Test: `backend/tests/core/test_rls_coverage.py`, `backend/tests/identity/test_isolation.py`, `backend/tests/core/test_permissions.py`

**Interfaces:**
- Produces: `from app.core.audit import AuditLog, write_audit`; `from app.modules.identity.deps import Principal, require, TenantDB, get_principal`; `require()` sin argumentos lanza `ValueError`; `ROLE_PERMISSIONS` es de solo lectura (`MappingProxyType`).

- [ ] **Step 1: Tests que fallan.** `test_architecture.py::test_core_does_not_import_modules` recorre con `ast` todos los `.py` de `app/core` y exige que ninguno importe `app.modules`. `test_permissions.py`: `require()` sin args lanza `ValueError`; asignar a `ROLE_PERMISSIONS[...]` lanza `TypeError`. `test_rls_coverage.py`: para cada tabla de negocio, al menos una política cuyo `qual` y `with_check` contienen `app.tenant_id` (en `tenants` y `memberships`, `app.user_id` o `app.tenant_id`); más un test de la función auxiliar que la detecta, que crea en una transacción con rollback una tabla con una política `USING (true)` y comprueba que se marca como inválida. `test_isolation.py`: un `UPDATE memberships SET tenant_id = <otro comercio>` falla por `WITH CHECK`, y un `DELETE` propio positivo borra exactamente una fila. Un test de que `get_profile` con membresía inexistente responde `401` en lugar de lanzar. Un test de que `sc_admin` tiene privilegio sobre una secuencia de una tabla creada por `sc_owner` después de la migración (crear y borrar una tabla temporal con `serial` usando `database_owner_url`).
- [ ] **Step 2: Verificar que fallan:** `cd backend && uv run pytest tests/core tests/identity -q`.
- [ ] **Step 3: Implementar.** Mover `AuditLog` a `core/audit.py` (la FK a `tenants.id` va por nombre de cadena) y actualizar todos los imports; mover `core/deps.py` a `modules/identity/deps.py` y actualizar imports (routers, tests); `require` valida que haya al menos un permiso; `ROLE_PERMISSIONS` con `MappingProxyType`; `get_profile` con `one_or_none` y `401`; `if tenant_id` → `is not None` en `db.py`; migración `0003_admin_sequences` con `ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO sc_admin` y el grant sobre las secuencias existentes (`downgrade` revierte).
- [ ] **Step 4: Verificar:** `uv run pytest -q` (toda la suite, incluye roundtrip de migraciones), `uv run ruff check . && uv run ruff format --check . && uv run mypy app`.
- [ ] **Step 5: Commit:** `refactor: desacoplar core de identity y cerrar deuda de la etapa 0`.

### Task 2: Unit of Work, errores de dominio, paginación y fábricas de test

**Files:**
- Create: `backend/app/core/{uow,errors,pagination}.py`, `backend/tests/factories.py`, `backend/tests/core/{test_uow,test_errors,test_pagination}.py`, `docs/arquitectura-backend.md`
- Modify: `backend/app/core/audit.py` (agrega `changed_fields`), `backend/app/modules/identity/deps.py` (agrega `get_uow` y `UowDep`), `backend/app/main.py`

**Interfaces:**
- Produces (`core/uow.py`): `class UnitOfWork` con `session: AsyncSession`, `tenant_id: UUID`, `user_id: UUID`, `async commit() -> None` (confirma la transacción; después de confirmar, cualquier uso lanza `RuntimeError`); `unit_of_work(*, tenant_id: UUID, user_id: UUID) -> AsyncContextManager[UnitOfWork]` (abre `tenant_session`; si se sale sin `commit()` se hace rollback). En `identity/deps.py`: `get_uow(principal) -> AsyncIterator[UnitOfWork]` y `UowDep = Annotated[UnitOfWork, Depends(get_uow, scope="function")]`.
- Produces (`core/errors.py`): `DomainError(code: str)` con `status_code` por subclase: `NotFound` 404, `Conflict` 409, `Invalid` 422, `BadRequest` 400; `register_error_handlers(app)` responde `{"detail": code}` y se usa en `create_app`. El mapeo es por `isinstance`.
- Produces (`core/pagination.py`): `PageParams` (dependencia con `page`, `page_size`; fuera de rango da 422), `Page[T]` (`items`, `total`, `page`, `page_size`), `escape_like(q: str) -> str`, `paginate(stmt, params) -> Select` (offset/limit).
- Produces (`core/audit.py`): `changed_fields(old: Mapping, new: Mapping, fields: Iterable[str]) -> dict[str, dict[str, Any]]` con `{"campo": {"old": ..., "new": ...}}` solo de lo que cambió (valores `Decimal` serializados como texto).
- Produces (`tests/factories.py`): `add_tenant(db, slug, name) -> UUID`, `add_member(db, tenant_id, email, role) -> Member` (con `user_id`, `tenant_id`, `email`, `role`), `bearer(member) -> dict[str, str]` (encabezado `Authorization` con un access token válido), y la fixture `api_client` (httpx sobre `create_app()`).

- [ ] **Step 1: Tests que fallan.** UoW: sin `commit()` la fila insertada no existe al volver a consultar; con `commit()` existe; `current_setting('app.tenant_id')` coincide con el comercio dado; usar la sesión tras `commit()` lanza `RuntimeError`. Errores: una ruta de prueba que lanza cada subclase responde su estado y `{"detail": codigo}`. Paginación: `page_size=0`, `201` y `page=0` dan 422; `escape_like("50%_\\")` devuelve el literal escapado y una búsqueda con `q="%"` solo encuentra filas que contienen un `%` real; `total` ignora `page`. `changed_fields` ignora campos iguales y serializa `Decimal`.
- [ ] **Step 2: Verificar que fallan:** `uv run pytest tests/core -q`.
- [ ] **Step 3: Implementar** las firmas anteriores. `unit_of_work` reutiliza `tenant_session`; `commit()` hace `session.commit()` dentro del contexto. `docs/arquitectura-backend.md` (una página, en español): estructura de un módulo, regla de dependencias, Repository y UoW con un ejemplo mínimo, errores y paginación, y el patrón `UowDep` + `require()` como única forma de exponer datos de un comercio.
- [ ] **Step 4: Verificar:** `uv run pytest -q`, `ruff`, `mypy`.
- [ ] **Step 5: Commit:** `feat(core): Unit of Work, errores de dominio y paginación`.

### Task 3: Fórmula de precio y casos de prueba compartidos

**Files:**
- Create: `contracts/pricing-vectors.json`, `backend/app/modules/catalog/__init__.py`, `backend/app/modules/catalog/pricing.py`, `backend/tests/catalog/test_pricing.py`

**Interfaces:**
- Produces: `compute_sale_price(cost: Decimal, markup_pct: Decimal, iva_pct: Decimal, ganancias_pct: Decimal, iibb_pct: Decimal, otros_pct: Decimal) -> Decimal` (redondeo `ROUND_HALF_UP` a `Decimal("0.0001")`; lanza `ValueError` si algún argumento es negativo). `contracts/pricing-vectors.json`: lista de objetos `{name, cost, markup_pct, iva_pct, ganancias_pct, iibb_pct, otros_pct, sale_price}` con todos los valores como texto decimal.

- [ ] **Step 1: Escribir los vectores y el test que falla.** Casos mínimos: costo 100, IVA 21, markup 35 → `163.3500`; todo en cero → `0.0000`; solo costo (sin impuestos ni markup) → igual al costo; los cuatro impuestos y markup; un caso de borde de redondeo que exige `ROUND_HALF_UP` (resultado exacto con quinto decimal 5); un caso donde `float` da otro resultado; costo máximo `9999999999.9999`. `test_pricing.py` recorre todos los vectores y compara `str`; un test aparte para negativo → `ValueError`.
- [ ] **Step 2: Verificar que falla:** `uv run pytest tests/catalog/test_pricing.py -q`.
- [ ] **Step 3: Implementar `pricing.py`** como función pura con `Decimal`, sin imports de FastAPI ni SQLAlchemy.
- [ ] **Step 4: Verificar:** `uv run pytest tests/catalog -q`, `ruff`, `mypy`.
- [ ] **Step 5: Commit:** `feat(catalog): fórmula de precio de venta y casos compartidos`.

### Task 4: Proveedores y clientes (`parties`)

**Files:**
- Create: `backend/alembic/versions/0004_parties.py`, `backend/app/modules/parties/{__init__,models,repository,schemas,service,router,documents}.py`, `backend/tests/parties/{test_documents,test_suppliers_api,test_customers_api,test_parties_isolation}.py`
- Modify: `backend/app/main.py` (registrar el router), `backend/openapi.json`, `src/api/schema.d.ts`

**Interfaces:**
- Consumes: `UowDep`, `require`, `PageParams`/`Page`/`escape_like`, `DomainError`, `write_audit`/`changed_fields`, `factories`.
- Produces (endpoints, `/api/v1`): `GET|POST /suppliers`, `GET|PATCH|DELETE /suppliers/{id}` (todo con `catalog.manage`); `GET /customers`, `GET /customers/{id}` (`catalog.read`); `POST /customers`, `PATCH|DELETE /customers/{id}` (`catalog.manage`). Listas con `q`, `status`, `sort`, `page`, `page_size`; proveedores filtran además por `category`; clientes por `category` e `iva_condition`. Códigos de conflicto: `supplier_tax_id_taken`, `customer_document_taken`; `404`: `supplier_not_found`, `customer_not_found`.
- Produces (`documents.py`): `is_valid_cuit(value: str) -> bool` (11 dígitos, dígito verificador módulo 11 con pesos 5,4,3,2,7,6,5,4,3,2; resto que da 10 es inválido) y `is_valid_dni(value: str) -> bool` (7 u 8 dígitos). Acepta guiones y los normaliza a solo dígitos al guardar.
- Produces (service): `parties.service.supplier_exists(uow, supplier_id) -> bool` (no borrado), que usará `catalog`.
- Modelos (`suppliers`, `customers`): campos del spec §5; enums como `TEXT` con `CHECK` (`iva_condition`: `responsable_inscripto`, `monotributo`, `exento`, `consumidor_final`; `doc_type`: `cuit`, `cuil`, `dni`; `category` de cliente: `VIP`, `Premium`, `Regular`, `Nuevo`; `status`: `active`, `inactive`). Índices únicos parciales (`WHERE deleted_at IS NULL`): `(tenant_id, tax_id)` donde `tax_id IS NOT NULL` y `(tenant_id, doc_type, doc_number)` donde no son nulos.

- [ ] **Step 1: Tests que fallan.** `test_documents`: `20123456786` válido, `20123456785` inválido, con guiones válido, 10 dígitos inválido, letras inválido; DNI de 7 y 8 dígitos válidos, 6 y 9 inválidos. Por API (con `factories`): alta, detalle, edición parcial y listado de proveedores y de clientes; permisos por rol (cajero: `GET /customers` 200, `POST|PATCH|DELETE /customers` 403, todo `/suppliers` 403; administrador y dueño 200); `409` con código estable al repetir CUIT de proveedor o documento de cliente en el mismo comercio, sin conflicto en otro comercio, y reutilizable tras borrar; cliente "responsable inscripto" sin CUIT → 422; CUIT con dígito inválido → 422; documento opcional para consumidor final; textos más largos que el máximo → 422; `q="%"` no devuelve todo; filtros y orden; un borrado deja `deleted_at` y no aparece en la lista pero sí en la base; el borrado y el cambio de documento crean fila de auditoría sin copiar email, teléfono ni dirección. `test_parties_isolation`: por cada tabla, otro comercio no lee, no actualiza ni borra (con `tenant_session` de B sobre filas de A).
- [ ] **Step 2: Verificar que fallan:** `uv run pytest tests/parties -q`.
- [ ] **Step 3: Implementar** migración (con `enable_tenant_rls` y los índices), modelos, repositorios, services (reglas y auditoría), schemas con validación (longitudes máximas) y router. Regenerar `openapi.json` y `schema.d.ts`.
- [ ] **Step 4: Verificar:** `uv run pytest -q`, `ruff`, `mypy`, test de cobertura RLS incluido.
- [ ] **Step 5: Commit:** `feat(parties): proveedores y clientes con RLS y permisos`.

### Task 5: Categorías y productos (`catalog`)

**Files:**
- Create: `backend/alembic/versions/0005_catalog.py`, `backend/app/modules/catalog/{models,repository,schemas,service,router}.py`, `backend/tests/catalog/{test_categories_api,test_products_api,test_products_restricted,test_catalog_isolation}.py`
- Modify: `backend/app/modules/parties/router.py` (borrar un proveedor llama antes a `catalog.service.assert_supplier_unreferenced`), `backend/app/main.py`, `backend/openapi.json`, `src/api/schema.d.ts`

**Interfaces:**
- Consumes: Tasks 1–4 y `compute_sale_price`, `parties.service.supplier_exists`.
- Produces (endpoints): `GET|POST /categories`, `PATCH|DELETE /categories/{id}` (lectura `catalog.read`, escritura `catalog.manage`); `GET /products` (`catalog.read`), `GET /products/{id}`, `POST /products`, `PATCH /products/{id}`, `DELETE /products/{id}` (`catalog.manage`). Códigos: `sku_taken`, `category_name_taken`, `category_in_use`, `category_not_found`, `supplier_not_found`, `product_not_found`, `supplier_in_use` (al borrar proveedor con productos no borrados), `sort_not_allowed`, `filter_not_allowed`.
- Produces (schemas): `ProductFull` (id, name, sku, description, category_id, supplier_id, cost, markup_pct, iva_pct, ganancias_pct, iibb_pct, otros_pct, sale_price, min_stock, max_stock, stock_quantity, status, created_at, updated_at) y `ProductRestricted` (id, name, sku, category_id, description, sale_price, stock_quantity, status). Quien tiene `catalog.manage` recibe `ProductFull`; quien solo tiene `catalog.read`, `ProductRestricted`. Ambos esquemas aparecen en OpenAPI.
- Produces (service, para `inventory`): `get_product_for_update(uow, product_id) -> Product` (`FOR UPDATE`; `product_not_found` si no existe o está borrado), `apply_stock_delta(uow, product_id, delta: Decimal) -> Decimal` (devuelve el saldo nuevo; `409 product_not_available` si el producto está inactivo; `409 insufficient_stock` si el saldo quedaría negativo), `assert_supplier_unreferenced(uow, supplier_id) -> None`.
- Reglas: `sale_price` se recalcula en alta y en cada `PATCH` que cambie costo, markup o cualquier porcentaje; `stock_quantity` nunca se modifica por `POST` ni `PATCH`. Orden permitido: `name`, `sku`, `sale_price`, `stock_quantity`, `created_at`; solo con `catalog.manage` además `cost`, `markup_pct`. Filtros: `category_id`, `status`, `q` (nombre y SKU) para todos; `supplier_id` y `stock_level` (`en_stock`, `bajo`, `sin_stock`; `bajo` usa `min_stock`) solo con `catalog.manage`. Una categoría con productos no borrados no se borra. Restricciones de base: `cost >= 0`, porcentajes entre 0 y 1000, `max_stock >= min_stock` si ambos están, `status` válido; índices únicos parciales para SKU y nombre de categoría (sin distinguir mayúsculas). Auditoría: `product.created`, `product.price_changed` (con `changed_fields` de costo, markup, porcentajes y precio), `product.deleted`, `category.deleted`.

- [ ] **Step 1: Tests que fallan.** CRUD de categorías y productos; el precio guardado coincide con `compute_sale_price` en alta y tras cada cambio; permisos por rol; **cajero:** el JSON crudo de lista y detalle contiene exactamente las claves de `ProductRestricted` y ninguna otra, ordenar por `cost`, `markup_pct`, o filtrar por `supplier_id` o `stock_level` da `400` con `sort_not_allowed`/`filter_not_allowed` y el cuerpo del error no contiene el valor oculto, y un producto con costo distintivo no aparece en ninguna respuesta del cajero (búsqueda `q` por ese número no lo encuentra); SKU repetido `409` (mismo comercio), reutilizable tras borrar y entre comercios; categoría repetida ignorando mayúsculas; proveedor o categoría inexistentes o borrados en el alta; `q` hostil (`%`, `_`, 10 000 caracteres) y `page_size` fuera de rango; filtros de nivel de stock con productos en cada estado; borrar categoría con productos `409`; borrar proveedor con productos `409 supplier_in_use`; un producto borrado no se lista, no se devuelve por id y no se puede ajustar (`apply_stock_delta` falla); auditoría de cambio de precio con valores anterior y nuevo. `test_catalog_isolation` por cada tabla.
- [ ] **Step 2: Verificar que fallan:** `uv run pytest tests/catalog tests/parties -q`.
- [ ] **Step 3: Implementar** migración, modelos, repositorios, services, schemas y router. Elegir la forma de entregar `ProductFull` o `ProductRestricted` según los permisos del principal de modo que el contrato OpenAPI refleje ambos y la serialización no pueda incluir campos ocultos (se verifica con el JSON crudo). Regenerar `openapi.json` y `schema.d.ts`.
- [ ] **Step 4: Verificar:** `uv run pytest -q`, `ruff`, `mypy`.
- [ ] **Step 5: Commit:** `feat(catalog): categorías y productos con precio guardado y vista restringida`.

### Task 6: Movimientos de stock (`inventory`)

**Files:**
- Create: `backend/alembic/versions/0006_inventory.py`, `backend/app/modules/inventory/{__init__,models,repository,schemas,service,router}.py`, `backend/tests/inventory/{test_stock_api,test_stock_concurrency,test_stock_invariants,test_inventory_isolation}.py`
- Modify: `backend/app/modules/catalog/{schemas,router}.py` (el alta acepta `initial_stock`), `backend/app/main.py`, `backend/openapi.json`, `src/api/schema.d.ts`

**Interfaces:**
- Consumes: `catalog.service.get_product_for_update`, `apply_stock_delta`, `UowDep`, `require`.
- Produces (endpoints, ambos `catalog.manage`): `POST /products/{id}/stock-movements` con `{kind: "initial" | "adjustment_in" | "adjustment_out", quantity: Decimal > 0, reason: str | None}` que responde el movimiento; `GET /products/{id}/stock-movements` paginado, el más nuevo primero. `POST /products` acepta `initial_stock: Decimal >= 0 = 0`; si es mayor que cero registra el movimiento `initial` en la misma transacción. Códigos: `initial_not_allowed` (el producto ya tiene movimientos), `reason_required` (en ajustes), `product_not_available`, `insufficient_stock`.
- Produces (`stock_movements`): `id`, `tenant_id`, `product_id`, `kind`, `quantity` (con signo, ≠ 0, `CHECK` coherente con `kind`), `balance_after`, `reason`, `reference_type`/`reference_id` (nulos por ahora), `created_by`, `created_at`; `REVOKE UPDATE, DELETE` a `sc_app`; índice `(tenant_id, product_id, created_at)`.
- Produces (service): `record_movement(uow, actor: UUID, product_id: UUID, kind, quantity: Decimal, reason: str | None) -> StockMovement`; `record_initial_stock(uow, actor, product_id, quantity) -> StockMovement | None`. Auditoría `stock.adjusted` con tipo, cantidad, motivo, saldo anterior y nuevo. `catalog` e `inventory` no se importan mutuamente a nivel de service: la creación con stock inicial se compone en el router de catalog, que llama a `inventory.service`.

- [ ] **Step 1: Tests que fallan.** Alta con y sin stock inicial (movimiento `initial` y saldo); si el movimiento falla, el producto no queda creado (atomicidad); `initial` rechazado si ya hay movimientos; ajuste de entrada y de salida con saldo y `balance_after` correctos; salida mayor al saldo `409 insufficient_stock` sin movimiento ni cambio de saldo; motivo obligatorio en ajustes; producto inactivo o borrado `409/404`; historial paginado y ordenado; permisos (cajero `403` en ambos endpoints; administrador y dueño `200`); **concurrencia** (tareas `asyncio.gather` con sesiones reales, sin pausas fijas): dos salidas de 6 sobre un saldo de 10 → exactamente una `200` y una `409`, saldo final 4; 20 entradas simultáneas de 1 → saldo 20 y 20 movimientos; **invariante:** tras una secuencia aleatoria con semilla fija de ajustes válidos e inválidos, `stock_quantity` es igual a la suma de `quantity` de los movimientos; `sc_app` no puede `UPDATE` ni `DELETE` un movimiento; auditoría con anterior y nuevo; `test_inventory_isolation`.
- [ ] **Step 2: Verificar que fallan:** `uv run pytest tests/inventory -q`.
- [ ] **Step 3: Implementar** migración, modelo, repositorio, service, schemas y router; enganchar `initial_stock` en el alta de producto. Regenerar `openapi.json` y `schema.d.ts`.
- [ ] **Step 4: Verificar:** `uv run pytest -q` (repetir `tests/inventory/test_stock_concurrency.py` tres veces para descartar fragilidad), `ruff`, `mypy`.
- [ ] **Step 5: Commit:** `feat(inventory): libro de movimientos de stock con saldo atómico`.

### Task 7: Prueba de aceptación del backend y contrato

**Files:**
- Modify: `backend/tests/test_acceptance.py`, `backend/openapi.json`, `src/api/schema.d.ts`

**Interfaces:**
- Consumes: todo lo anterior.

- [ ] **Step 1: Escribir los tests.** `test_two_tenants_catalog_end_to_end_isolation`: con la CLI se crean `tienda-a` y `tienda-b`, cada una con dueño y cajero; cada dueño crea una categoría, un proveedor, un cliente y un producto con costo distintivo y stock inicial, y hace un ajuste de stock. Se verifica: (a) cada dueño lista solo lo suyo en categorías, proveedores, clientes y productos; (b) ninguna respuesta de A (listas, detalles, historial de stock, errores `404`/`409`, respuestas de alta) contiene ids, SKU, nombres, documentos ni costo de B; (c) pedir por id un recurso de B desde A responde `404`; (d) el cajero de A recibe en productos solo las claves restringidas, ningún costo de A ni de B aparece en su tráfico, `GET /suppliers` y el historial de stock dan `403`; (e) suspender `tienda-a` con la CLI deja a ambos usuarios de A en `403` en las nuevas rutas mientras B opera.
- [ ] **Step 2: Verificar que pasa por la razón correcta** y demostrar con mutaciones temporales (revertidas, resumidas en el informe) que cada aserción puede fallar: quitar el filtro de comercio en un repositorio **y** deshabilitar la RLS de `products`; devolver `ProductFull` al cajero; omitir el chequeo de permiso en `GET /suppliers`.
- [ ] **Step 3: Regenerar y verificar el contrato:** `uv run python scripts/export_openapi.py`, `pnpm gen:api`; `git diff --exit-code` tras regenerar no muestra cambios; `uv run pytest -q`, `ruff`, `mypy`.
- [ ] **Step 4: Commit:** `test: aceptación de catálogo y terceros entre dos comercios`.

### Task 8: Base del frontend de la etapa

**Files:**
- Create: `src/lib/pricing.ts`, `src/lib/pricing.test.ts`, `src/hooks/use-debounced-value.ts`, `src/components/data-pagination.tsx`, `src/api/errors.ts`, `src/auth/roles.ts`, `src/test/{fetch-mock.ts,render.tsx}`
- Modify: `package.json` (dependencias `decimal.js`; dev `jsdom`, `@testing-library/react`, `@testing-library/user-event`), `src/api/client.ts` (un `403` con `tenant_suspended` o `membership_disabled` termina la sesión como un refresh fallido), `src/api/client.test.ts`, `src/components/sidebar.tsx` (botón "Cerrando…" deshabilitado mientras dura el logout; etiquetas de rol desde `roles.ts`), `src/routes/login.tsx` (etiquetas de rol), `src/auth/access.ts` (normaliza `pathname`: sin barra final, query ni hash), `src/auth/access.test.ts`

**Interfaces:**
- Produces: `computeSalePrice(input: { cost: string; markupPct: string; ivaPct: string; gananciasPct: string; iibbPct: string; otrosPct: string }): string` (`Decimal`, `ROUND_HALF_UP` a 4 decimales, mismo resultado que el backend); `useDebouncedValue<T>(value: T, ms?: number): T` (300 por defecto); `DataPagination({ page, pageSize, total, onPageChange })`; `apiErrorMessage(code: string | undefined): string` con textos en español para todos los códigos de las Tasks 4–6 y uno genérico; `ROLE_LABELS: Record<Role, string>` en `src/auth/roles.ts`; en `src/test/`: `mockFetch(routes)` (simula `fetch` por método y ruta con respuestas JSON y registra las llamadas) y `renderWithProviders(ui)` (con `QueryClientProvider`, y el router o contexto de auth que se necesite). Las pruebas de pantalla usan `// @vitest-environment jsdom`.

- [ ] **Step 1: Tests que fallan.** `pricing.test.ts` recorre `contracts/pricing-vectors.json` (importado por ruta relativa) y compara el texto exacto; un caso de entrada vacía o inválida devuelve `"0.0000"`. `client.test.ts`: un `403` con `tenant_suspended` llama a los listeners de sesión terminada y deja el token en `null`; un `403` con otro código no. `access.test.ts`: `/caja/`, `/caja?x=1` y `/caja#h` se tratan como `/caja`. Prueba de `useDebouncedValue` con temporizadores simulados.
- [ ] **Step 2: Verificar que fallan:** `pnpm test`.
- [ ] **Step 3: Implementar** lo anterior y los ajustes de sesión; `pnpm gen:api` no debe producir cambios.
- [ ] **Step 4: Verificar:** `pnpm test`; `pnpm exec eslint` sobre los archivos tocados → exit 0; `pnpm -s typecheck | grep -E "^src/(api|auth|lib|hooks|test|components)/"` → sin salida; `pnpm build`.
- [ ] **Step 5: Commit:** `feat(frontend): base de la etapa 1 (precio, errores, paginación y utilidades de prueba)`.

### Task 9: Pantalla de Proveedores conectada

**Files:**
- Modify: `src/screens/suppliers-screen.tsx`, `src/screens/supplier-modal.tsx`
- Create: `src/screens/suppliers-screen.test.tsx`

**Interfaces:**
- Consumes: `$api` (nombres de las operaciones y rutas de `schema.d.ts`, verificados en `openapi-react-query` instalado), `useDebouncedValue`, `DataPagination`, `apiErrorMessage`, `mockFetch`, `renderWithProviders`.
- Produce: la pantalla sin datos de ejemplo; mismo diseño visual.

- [ ] **Step 1: Tests que fallan** (API simulada): muestra el estado de carga y luego la lista; estado vacío; estado de error con botón de reintento; la búsqueda envía `q` tras el retardo (no en cada tecla); el filtro de estado y de categoría llegan como parámetros; cambiar de página consulta la página pedida; crear un proveedor envía `POST` con los campos y refresca la lista; un `409 supplier_tax_id_taken` muestra el mensaje en español en el formulario sin cerrarlo; editar envía solo los campos cambiados; borrar pide confirmación, llama `DELETE` y refresca; un `409 supplier_in_use` muestra su mensaje; no aparecen la calificación ni otros datos de ejemplo.
- [ ] **Step 2: Verificar que fallan:** `pnpm test src/screens/suppliers-screen.test.tsx`.
- [ ] **Step 3: Implementar.** Filtros y paginación en el servidor; invalidar la consulta tras cada alta, cambio o borrado; ocultar las columnas y tarjetas que dependen de datos que aún no existen (compras, calificación).
- [ ] **Step 4: Verificar:** `pnpm test`; `eslint` y `typecheck` de los archivos tocados sin errores; `pnpm build`; `pnpm -s typecheck | grep -c "error TS"` ≤ 87.
- [ ] **Step 5: Verificación contra el stack real** (`docker compose up -d --build`; crear un comercio y un administrador con la CLI; `pnpm dev`): alta, edición, búsqueda, filtro, borrado y el conflicto de CUIT, con Playwright si hay herramienta o por API si no; lo que no se pueda verificar se declara.
- [ ] **Step 6: Commit:** `feat(frontend): pantalla de proveedores conectada a la API`.

### Task 10: Pantalla de Clientes conectada

**Files:**
- Modify: `src/screens/customers-screen.tsx`, `src/screens/customer-modal.tsx`
- Create: `src/screens/customers-screen.test.tsx`

**Interfaces:**
- Consumes: igual que la Task 9.
- Produce: la pantalla sin datos de ejemplo; el modal reemplaza `customerType` (A/B/C) por **condición IVA** y agrega tipo y número de documento; se ocultan "total de compras", saldo y cualquier columna que dependa de ventas.

- [ ] **Step 1: Tests que fallan:** los mismos casos de lista, vacío, error, búsqueda con retardo, filtros (categoría, condición IVA, estado), paginación, alta, edición y borrado de la Task 9, más: el selector de condición IVA ofrece las cuatro opciones; elegir "responsable inscripto" exige tipo CUIT y marca el campo si falta antes de enviar; un `422` por dígito verificador inválido y un `409 customer_document_taken` se muestran en español junto al campo; el documento es opcional para consumidor final; ninguna columna de ventas.
- [ ] **Step 2: Verificar que fallan:** `pnpm test src/screens/customers-screen.test.tsx`.
- [ ] **Step 3: Implementar** con el mismo patrón de la Task 9.
- [ ] **Step 4: Verificar:** `pnpm test`; `eslint` y `typecheck` de los archivos tocados sin errores; `pnpm build`; el total de `tsc` no sube.
- [ ] **Step 5: Verificación contra el stack real:** alta de un cliente de cada condición IVA, búsqueda por documento, conflicto de documento y borrado; con Playwright si hay herramienta; declarar lo no verificado.
- [ ] **Step 6: Commit:** `feat(frontend): pantalla de clientes con condición IVA y documento`.

### Task 11: Pantalla de Productos conectada

**Files:**
- Modify: `src/screens/products-screen.tsx`, `src/screens/product-modal.tsx`
- Create: `src/screens/category-dialog.tsx`, `src/screens/stock-adjust-dialog.tsx`, `src/screens/stock-history-dialog.tsx`, `src/screens/products-screen.test.tsx`

**Interfaces:**
- Consumes: igual que la Task 9, `computeSalePrice` y los endpoints de las Tasks 5 y 6.
- Produce: la pantalla (con la vista completa del producto, porque el cajero no accede a ella) con filtros en el servidor por categoría, proveedor, estado y nivel de stock; el modal con vista previa del precio calculada con `computeSalePrice`; selector de categoría con acceso al diálogo para crear, renombrar y borrar categorías; selector de proveedor (primeros 200 del listado) con opción vacía; campo de stock inicial solo en el alta; acción "Ajustar stock" (entrada o salida con motivo) y el historial de movimientos paginado.

- [ ] **Step 1: Tests que fallan:** lista, vacío, error, búsqueda con retardo y filtros (incluye "Stock bajo" y "Sin stock") llegan como parámetros; paginación; la vista previa muestra el mismo precio que el vector compartido para un caso dado y se actualiza al cambiar un porcentaje; alta con stock inicial envía `initial_stock`; edición envía solo lo cambiado y refresca el precio guardado que devuelve el servidor; `409 sku_taken` en español junto al campo; ajuste de stock envía el tipo y motivo y actualiza el saldo; un `409 insufficient_stock` muestra su mensaje; el historial lista movimientos con saldo; crear una categoría desde el modal la deja seleccionada; borrar una categoría en uso muestra `category_in_use`; un producto inactivo se distingue visualmente.
- [ ] **Step 2: Verificar que fallan:** `pnpm test src/screens/products-screen.test.tsx`.
- [ ] **Step 3: Implementar** con el mismo patrón; los campos de impuestos y markup se mantienen como en el modal actual.
- [ ] **Step 4: Verificar:** `pnpm test`; `eslint` y `typecheck` de los archivos tocados sin errores; `pnpm build`; el total de `tsc` no sube (se espera que baje).
- [ ] **Step 5: Verificación contra el stack real:** alta con stock inicial, edición de costo y comprobación del precio guardado, ajuste de entrada y de salida, intento de salida mayor al saldo, historial, filtros y borrado; además, con el login de un cajero, confirmar por API que el listado no trae costo; con Playwright si hay herramienta; declarar lo no verificado.
- [ ] **Step 6: Commit:** `feat(frontend): pantalla de productos con categorías, precio y stock`.

### Task 12: CI, documentación e integración

**Files:**
- Modify: `.github/workflows/ci.yml`, `README.md`, `docs/dev-setup.md`, `docs/deuda-tecnica-etapa-0.md` (renombrar a `docs/deuda-tecnica.md` si conviene; quitar lo resuelto y sumar lo nuevo)

- [ ] **Step 1: CI.** Agregar al job de frontend `pnpm exec eslint` sobre los archivos que esta y la etapa anterior dejaron limpios: `src/api src/auth src/lib src/hooks src/test src/routes src/app.tsx src/components/{navigation.ts,sidebar.tsx,topbar.tsx,data-pagination.tsx} src/screens/{suppliers,customers,products}-screen.tsx src/screens/{supplier,customer,product}-modal.tsx src/screens/{category-dialog,stock-adjust-dialog,stock-history-dialog}.tsx`; y un paso `pnpm -s typecheck | grep -E "^src/(api|auth|lib|hooks|test|routes|components)/" && exit 1 || true`. Validar el YAML con `yaml.safe_load`.
- [ ] **Step 2: Documentación.** README: estado del backend (etapa 1 hecha), enlace a `docs/arquitectura-backend.md`; `dev-setup.md`: cómo regenerar el contrato y correr las pruebas nuevas; deuda: marcar lo resuelto de la etapa 0 y listar lo que quedó (UX de sesión pendiente, límites de paginación de selectores, política de stock negativo para la etapa 2, permiso para que el cajero cree clientes).
- [ ] **Step 3: Verificación final de la etapa:** `docker compose up -d --build`; `cd backend && uv run pytest` (toda la suite, repetir los tests de concurrencia tres veces), `ruff check`, `ruff format --check`, `mypy app`; `pnpm test`, `pnpm build`; `pnpm gen:api` y `export_openapi.py` sin diferencias (`git diff --exit-code`); `pnpm -s typecheck | grep -c "error TS"` ≤ 87; `docker compose down` sin `-v`.
- [ ] **Step 4: Commit:** `ci: eslint de la etapa 1; docs: arquitectura, deuda y estado`.
- [ ] **Step 5: Integrar.** Con la etapa verificada, usar `superpowers:finishing-a-development-branch`; el merge a `main` y el push los confirma Agustín.

---

## Autorrevisión

- **Cobertura del spec:** metas de productos (T3, T5), categorías (T5), stock como libro y saldo (T6), proveedores y clientes con condición IVA y documento (T4), listados con búsqueda, filtros, orden y paginación en el servidor (T2, T4–T6), permisos y vista restringida del cajero (T5–T7), auditoría (T2, T4–T6), infraestructura Repository + UoW y test RLS estricto (T1, T2), pantallas conectadas sin cambiar el diseño (T8–T11), reglas de borrado, documento, `initial` y condiciones de pago (T4–T6), fórmula con casos compartidos (T3, T8), pruebas de aislamiento, permisos, concurrencia, unicidad y aceptación (T4–T7), deuda de la etapa 0 de la sección Etapa 1 (T1, T8, T12; lo que no entra queda en la deuda documentada).
- **Consistencia de nombres:** `UnitOfWork`, `unit_of_work`, `UowDep`, `DomainError` y subclases, `PageParams`, `Page`, `escape_like`, `changed_fields`, `compute_sale_price`/`computeSalePrice`, `ProductFull`/`ProductRestricted`, `get_product_for_update`, `apply_stock_delta`, `assert_supplier_unreferenced`, `supplier_exists`, `record_movement`, `record_initial_stock` y los códigos de error se definen una vez y se usan igual en las tareas posteriores.
- **Proporción:** el plan fija archivos, firmas, valores del spec y pruebas, sin cuerpos de funciones.
- **Decisiones que toma el plan y no estaban en el spec:** `core/deps.py` pasa a `modules/identity/deps.py` y `AuditLog` a `core/audit.py` para que `core/` no importe módulos; `commit()` explícito en el UoW (sin confirmar se hace rollback); el filtro `stock_level` queda restringido al rol con gestión porque revela `min_stock`; el selector de proveedor del modal carga los primeros 200; la creación con stock inicial se compone en el router de `catalog`; `decimal.js` en el frontend; migraciones `0003` a `0006`.

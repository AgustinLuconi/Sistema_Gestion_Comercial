# Deuda técnica

Puntos diferidos, agrupados por la etapa en que conviene atenderlos. Los de la etapa 0 que ya se resolvieron figuran como tales; lo que sigue abierto se detalla por área. "Dónde" apunta al archivo o módulo.

## Resuelto en la etapa 1 (deuda de la etapa 0)

- `core/` ya no importa `modules.identity`: `AuditLog` vive en `core/audit.py` y las dependencias de identidad en `modules/identity/deps.py`. Un test (`tests/core/test_architecture.py`) lo hace cumplir, y otro prohíbe que un `service.py`, `repository.py` o `models.py` importe el `router.py` de otro módulo.
- Privilegios de secuencias para `sc_admin`: migración `0003_admin_sequences`.
- El test de cobertura RLS compara cada política con la expresión canónica de forma exacta, sea cual sea el rol, y fija una foto exacta de las políticas de `tenants` y `memberships` (`tests/core/test_rls_coverage.py`).
- Tests de memberships: un UPDATE no puede mover una membresía a otro comercio y el DELETE positivo (`tests/identity/test_isolation.py`).
- Detalles de código: `require()` sin permisos falla al declararse, `ROLE_PERMISSIONS` es de solo lectura (`MappingProxyType`), `_http_error` usa `isinstance`, `tenant_id` se compara con `is not None` y `get_profile` usa `one_or_none`.
- Un 403 `tenant_suspended` o `membership_disabled` a mitad de sesión termina la sesión en el cliente (`src/api/client.ts`).
- El test "does not loop" del cliente verifica los dos intentos de refresh.
- Docstrings de `core/uow.py` (`RuntimeError` frente a `InvalidRequestError` tras el commit) y de `core/persistence.py` (`populate_existing` solo descarta cambios bajo `no_autoflush`), y la guía de arquitectura (401/403).
- Un 404 al borrar un proveedor, cliente o producto ya refresca la lista.
- CI corre eslint y typecheck sobre los archivos limpios (ver `.github/workflows/ci.yml`) y limita el total de errores de `tsc` a 75.
- El patrón `UowDep` + `require()` como única forma de exponer datos de un comercio está documentado en `docs/arquitectura-backend.md`.

## Resuelto en la mejora de robustez del 2026-12-21

- `unit_of_work` sella la sesión también al salir sin commit, y un fallo del `rollback()` se registra en el log (`uow.rollback_failed`) sin tapar la excepción original (`tests/core/test_uow.py`).
- `core/errors.py` usa `cast` en lugar de `assert` en los dos handlers.
- `compute_sale_price` redondea dentro de su propio contexto (no depende de la precisión del llamador) y rechaza `NaN`, infinitos (`ValueError`) y tipos que no son `Decimal` (`TypeError`), con tests.
- La regla `supplier_in_use` la exige el service: `parties.service.delete_supplier` recibe `assert_unreferenced` como parámetro obligatorio, así que ningún llamador puede saltearla.
- Índice único parcial `uq_stock_movements_tenant_id_product_id_initial` (migración `0007_unique_initial_stock`): la base rechaza un segundo stock inicial aunque se escriba sin pasar por el service.
- `inventory.service.list_movements` usa una consulta de existencia (`catalog.service.assert_product_exists`) en lugar de armar un `ProductFull`.
- Los borrados de productos y categorías guardan en la auditoría el SKU y el nombre, o el nombre.
- CI corre `alembic check`; `alembic/env.py` excluye las tablas `procrastinate_*`.

## Etapa 2 (ventas y Caja)

### Decisiones de producto pendientes

- **Stock negativo:** hoy un ajuste manual nunca deja el saldo por debajo de 0 (`409 insufficient_stock`). Las ventas pueden necesitar vender sin stock cargado: decidir la política (permitir con aviso, o configurable por comercio) antes de construir la venta.
- **Permiso del cajero sobre clientes:** el cajero no llega a `/clientes` (ruta y menú exigen `catalog.manage`) ni puede crear o ver clientes desde el backend para una venta. Definir un permiso propio (por ejemplo, alta y consulta de clientes sin edición ni borrado) y ajustar `navigation.ts`, `access.test.ts` y los `require(...)` de `parties`.
- **Selectores de categoría y proveedor limitados a los primeros 200** (`src/hooks/use-catalog-lookups.ts`, `page_size` máximo de la API): con más opciones el valor guardado puede no aparecer y el selector muestra otra. Pasar a búsqueda con autocompletado o mostrar una opción "(no listado)".

## Frontend

- **UX de sesión pendiente:** el logout no muestra "Cerrando…"; el logout sin red deja la cookie viva sin aviso; posible rebote del router tras el login; el selector de comercio muestra el rol crudo; un usuario sin pantallas queda trabado en login; `canAccess` no normaliza la ruta; líneas de más de 100 caracteres en `navigation.ts`; `.tanstack` en `.gitignore` sin barra final.
- Refresh del cliente: hay un refresh extra con el token viejo y un segundo intento inmediato con la misma cookie. `endSession` (`src/api/client.ts`) dispara los listeners una vez por cada 403 simultáneo (falta un guard); la excepción para `/api/v1/auth/` también excluye logout y refresh; `logout()` puede rechazar sin manejar.
- Archivos con errores previos de eslint o `tsc`: `src/hooks/use-mobile.tsx`, `src/hooks/use-toast.ts` y las pantallas de `src/screens/` que no son de la etapa 1 (75 errores de `tsc`). Corregirlas y sumarlas a la lista de eslint de CI.
- Errores de validación 422 del servidor sin código estable: la pantalla muestra un mensaje genérico; mostrar `detail[].msg` junto al campo. `src/api/errors.ts` no cubre `email_taken` ni `membership_not_found`.
- Paginación: `useClampedPage` ya vuelve a una página válida al borrar el último elemento de la página (Proveedores, Clientes, Productos e historial de stock). Queda: `DataPagination` no recorta `page > pages` (muestra "Página 5 de 3" hasta que corre el efecto); `lastPage` devuelve `NaN` o `Infinity` con `pageSize` 0 (`DataPagination` ya no se dibuja con `pageSize <= 0`); `renderBody` con items vacíos, total > 0 y página válida deja el esqueleto de carga para siempre (limitar la rama a `page > lastPage`); `setPage` debe ser estable (`useCallback`) y no está documentado en `use-clamped-page.ts`.
- Pantallas de proveedores y clientes: un 404 al editar un proveedor no refresca la lista (`supplier-modal.tsx` no avisa como los de clientes y productos); `clearFilters` con valores retrasados parpadea; el email del cliente se valida más laxo que `EmailStr` del backend; el placeholder de búsqueda no menciona el email.
- Clientes: `aria-invalid` solo marca `doc_number` ante `document_incomplete`, no `doc_type`; vaciar el límite de crédito al editar envía `0.00` sin aviso.
- Productos: `products-screen.tsx` ronda las 450 líneas y repite bloques de esqueleto y error con las otras pantallas (extraer un componente común); el selector de categoría/proveedor muestra la primera opción si el valor no está en los 200 cargados o falla la consulta; `stockLevelOf` lanzaría con `min_stock` indefinido si se usara con la vista restringida (hoy inalcanzable); el campo Ganancia muestra de 2 a 4 decimales (el original 2); `<output>` con `role=status` anuncia en cada tecla.
- Pruebas: `renderWithProviders` es síncrono (usar `findBy*`); `mockFetch` no distingue por query, `restore` deshace todos los stubs, y el wrapper `{status, body}` se presta a error (envolver siempre en `{body}`); falta un test del 204 en `fetch-mock`, de Escape en un diálogo anidado y de ramas de `stock-dialogs` (solo afirma la lista, no el detalle); ruido de jsdom por `scrollTo`; el test de `formatPercentText` usa `import()` dinámico.
- Diseño: en las pantallas de proveedores, clientes y productos se quitaron las tarjetas de métricas y el botón "Generar SKU" porque no tienen respaldo en la API; confirmar con producto si deben volver (el spec dice que el diseño visual no cambia).

## Backend

### Núcleo (`app/core/`)

- `_blank_to_none` y las constantes `QTY_DIGITS`/`QTY_PLACES` están duplicadas entre `catalog` e `inventory`: llevarlas a `core`.
- Los tests de `tests/catalog/` necesitan la base por el `autouse` de `clean_db`, aunque algunos no la usen (pricing).
- Tests de arquitectura y RLS: la foto exacta de `tenants` fija saltos de línea e indentación del deparse de Postgres y puede fallar ruidosamente al subir de versión; la sonda de secuencias hace un commit real (comentarlo); un import de `get_settings` dentro de una función en `test_isolation`; ningún test afirma `NOBYPASSRLS` en `sc_app`.

### Catálogo, terceros e inventario

- **Búsqueda sin índice:** `ILIKE '%q%'` sobre nombre, SKU, documento y email hace escaneo secuencial. Con catálogos grandes, índice `pg_trgm` (`modules/{catalog,parties}/repository.py`).
- Faltan tests permanentes de las carreras alta-contra-borrado de categoría y de proveedor: si alguien quita el `FOR SHARE` de `_check_category` o `_check_supplier`, ningún test falla.
- El alta de un producto inactivo con stock inicial responde `409 product_not_available` con un mensaje confuso: deshabilitar el stock inicial en el modal cuando el estado es Inactivo, o dar un mensaje específico.
- Sumar un test que recorra los parámetros de `GET /products` en el OpenAPI y exija que cada uno esté en una lista de visibles o en `HIDDEN_PRODUCT_FIELDS`.
- Los esquemas `Update` heredan de `Create` con `type: ignore[assignment]` (viola Liskov; son 7 líneas); los alias `Text20`…`Text2000` se repiten; `digits_only` quita guiones en cualquier posición; `Money`/`Percentage` aceptan `"1_000"` y dígitos árabes porque `Decimal()` es permisivo; `_flush` del service de `parties` usa `assert` como control de flujo; `_category_conflict` ignora su parámetro.
- Porcentaje máximo 999.9999 (por `NUMERIC(7,4)`), frente a 0–1000 del spec: desvío aceptado.
- La auditoría de borrados de proveedores y clientes (`supplier.deleted`, `customer.deleted`) guarda `data={}`: decidir qué identificador sin datos personales guardar (los de productos y categorías ya guardan SKU y nombre).
- Todo filtro nuevo que revele campos ocultos al cajero debe sumarse a `HIDDEN_PRODUCT_FIELDS` (`catalog/service.py`); no hay verificación automática de que el campo nuevo esté cubierto.
- Aislamiento: ningún repositorio filtra por `tenant_id`, el aislamiento es solo RLS (decisión desde la etapa 0). Si se quiere defensa en profundidad, agregar un filtro explícito.
- Tests: falta un `UPDATE ... SET tenant_id` cruzado en terceros; la aserción del historial es tautológica en el segundo elemento; la suspensión del comercio no se prueba sobre POST, PATCH y DELETE; `admin_db` sin uso en un test; `test_products_api.py` tiene 695 líneas (partirlo); dos `# fmt: skip`.
- El orden de validación de FastAPI devuelve 422 antes que 403 con JSON malformado.

## Etapa 2 (primera tarea real del worker)

- `test_worker` deja filas en `procrastinate_jobs` (`clean_db` excluye `procrastinate_%`).
- Helper de contexto de comercio para tareas: el conector de Procrastinate no pasa por `tenant_session`.

## Etapa 3 (compras y reportes)

- Los reportes cortan los días en hora argentina fija (`reports.repository.BUSINESS_TZ`): falta una zona por comercio.
- Borrar un proveedor solo mira si tiene productos: no frena con órdenes abiertas (queda la orden con el proveedor borrado).
- Un producto borrado con una orden pendiente no se puede recibir (`404 product_not_found`).
- `sc_app` puede borrar `purchase_order_items` (el borrador reemplaza sus ítems); la regla "solo en borrador" la sostiene la aplicación, no la base.
- Recepción sin "deshacer": un error de carga se corrige con un ajuste de stock.

## Resuelto en la etapa 4 (despliegue)

- Imagen de uv fijada (0.14.0) y `COPY --chown` en lugar de `chown -R`.
- `docker-compose.prod.yml` con `restart` y `healthcheck`, sin el puerto de la base publicado, y la API y el worker solo con `sc_app` (OWNER solo en `migrate`, ADMIN solo en la CLI como servicio de un solo uso).
- En producción la API no arranca con `COOKIE_SECURE=false` ni con un `JWT_SECRET` de ejemplo.
- `docker-compose.yml` (desarrollo) sigue publicando la base en 5440: es solo para la máquina local.

## Etapa 4 (endurecimiento y despliegue)


- Email completo en `audit_log.data`: decidir la retención.
- `sc_app` tiene escritura sobre `alembic_version`: `REVOKE`.
- Actor obsoleto entre las dos transacciones de una petición.
- El conteo del último dueño ignora `users.is_active`.
- `last_login_at` se registra antes de validar el comercio.
- `forwarded-allow-ips` por fijar en el despliegue real.
- `ip="unknown"` comparte bucket de throttle.
- CLI: traceback ante EOF/Ctrl-C y config incompleta; reutiliza un usuario con `is_active=false`; lee la contraseña con la transacción abierta; rama `IntegrityError` sin test.
- Argon2 dentro de la transacción con advisory lock: una ráfaga de logins agota el pool 5+10.
- Log `auth.corrupt_password_hash` en ERROR sin rate limit.
- `iat` sin leeway (multi-instancia).
- `revoke_refresh` loguea `family_id=None`.
- Sesión deslizante sin tope absoluto y sin limpieza de `login_attempts` ni `refresh_tokens`.
- `sc_app` con SELECT/INSERT/UPDATE/DELETE sobre `users` y `refresh_tokens` (tablas globales sin RLS): privilegios por columna o `SECURITY DEFINER` para el lookup de login, y `REVOKE DELETE`.
- Tests de concurrencia frágiles (aceptan `[200, 403]`, pausa fija de 0.5 s).
- `procrastinate_version`: al actualizar Procrastinate hace falta una migración propia.
- Revisar explícitamente las tablas globales sin RLS (`users`, `refresh_tokens`, `login_attempts`, `procrastinate_*`).

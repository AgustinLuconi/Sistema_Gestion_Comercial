# Deuda técnica

Puntos diferidos, agrupados por la etapa en que conviene atenderlos. Los de la etapa 0 que ya se resolvieron figuran como tales; lo que sigue abierto se detalla por área. "Dónde" apunta al archivo o módulo.

## Resuelto en la etapa 1 (deuda de la etapa 0)

- `core/` ya no importa `modules.identity`: `AuditLog` vive en `core/audit.py` y las dependencias de identidad en `modules/identity/deps.py`. Un test (`tests/core/test_architecture.py`) lo hace cumplir, y otro prohíbe que un `service.py`, `repository.py` o `models.py` importe el `router.py` de otro módulo.
- Privilegios de secuencias para `sc_admin`: migración `0003_admin_sequences`.
- El test de cobertura RLS exige que toda política referencie `app.tenant_id` o `app.user_id` (`tests/core/test_rls_coverage.py`).
- Tests de memberships: un UPDATE no puede mover una membresía a otro comercio y el DELETE positivo (`tests/identity/test_isolation.py`).
- Detalles de código: `require()` sin permisos falla al declararse, `ROLE_PERMISSIONS` es de solo lectura (`MappingProxyType`), `_http_error` usa `isinstance`, `tenant_id` se compara con `is not None` y `get_profile` usa `one_or_none`.
- Un 403 `tenant_suspended` o `membership_disabled` a mitad de sesión termina la sesión en el cliente (`src/api/client.ts`).
- El test "does not loop" del cliente verifica los dos intentos de refresh.
- CI corre eslint y typecheck sobre los archivos limpios (ver `.github/workflows/ci.yml`) y limita el total de errores de `tsc` a 75.
- El patrón `UowDep` + `require()` como única forma de exponer datos de un comercio está documentado en `docs/arquitectura-backend.md`.

## Etapa 2 (ventas y Caja)

### Decisiones de producto pendientes

- **Stock negativo:** hoy un ajuste manual nunca deja el saldo por debajo de 0 (`409 insufficient_stock`). Las ventas pueden necesitar vender sin stock cargado: decidir la política (permitir con aviso, o configurable por comercio) antes de construir la venta.
- **Permiso del cajero sobre clientes:** el cajero no llega a `/clientes` (ruta y menú exigen `catalog.manage`) ni puede crear o ver clientes desde el backend para una venta. Definir un permiso propio (por ejemplo, alta y consulta de clientes sin edición ni borrado) y ajustar `navigation.ts`, `access.test.ts` y los `require(...)` de `parties`.
- **Selectores de categoría y proveedor limitados a los primeros 200** (`src/hooks/use-catalog-lookups.ts`, `page_size` máximo de la API): con más opciones el valor guardado puede no aparecer y el selector muestra otra. Pasar a búsqueda con autocompletado o mostrar una opción "(no listado)".

### Worker

- `test_worker` deja filas en `procrastinate_jobs` (`clean_db` excluye `procrastinate_%`).
- Helper de contexto de comercio para tareas: el conector de Procrastinate no pasa por `tenant_session`.

## Frontend

- **UX de sesión pendiente:** el logout no muestra "Cerrando…"; el logout sin red deja la cookie viva sin aviso; posible rebote del router tras el login; el selector de comercio muestra el rol crudo; un usuario sin pantallas queda trabado en login; `canAccess` no normaliza la ruta; líneas de más de 100 caracteres en `navigation.ts`; `.tanstack` en `.gitignore` sin barra final.
- Refresh del cliente: hay un refresh extra con el token viejo y un segundo intento inmediato con la misma cookie. `endSession` (`src/api/client.ts`) dispara los listeners una vez por cada 403 simultáneo (falta un guard); la excepción para `/api/v1/auth/` también excluye logout y refresh; `logout()` puede rechazar sin manejar.
- Archivos con errores previos de eslint o `tsc`: `src/hooks/use-mobile.tsx`, `src/hooks/use-toast.ts` y las pantallas de `src/screens/` que no son de la etapa 1 (75 errores de `tsc`). Corregirlas y sumarlas a la lista de eslint de CI.
- Errores de validación 422 del servidor sin código estable: la pantalla muestra un mensaje genérico; mostrar `detail[].msg` junto al campo. `src/api/errors.ts` no cubre `email_taken` ni `membership_not_found`.
- Paginación: `DataPagination` no recorta `page > pages` ("Página 5 de 3"); `useClampedPage` corrige en un efecto y no en el render (muestra un instante "Página 2 de 1") y su `lastPage` devuelve `NaN` o `Infinity` con `pageSize` 0; `renderBody` con items vacíos, total > 0 y página válida deja el esqueleto de carga para siempre; `setPage` debe ser estable (`useCallback`) y no está documentado.
- Pantallas de proveedores y clientes: un 404 al editar o borrar no refresca la lista (invalidar la consulta en `onError`); `clearFilters` con valores retrasados parpadea; el email del cliente se valida más laxo que `EmailStr` del backend; el placeholder de búsqueda no menciona el email.
- Clientes: `aria-invalid` solo marca `doc_number` ante `document_incomplete`, no `doc_type`; vaciar el límite de crédito al editar envía `0.00` sin aviso.
- Productos: `products-screen.tsx` ronda las 450 líneas y repite bloques de esqueleto y error con las otras pantallas (extraer un componente común); el selector de categoría/proveedor muestra la primera opción si el valor no está en los 200 cargados o falla la consulta; `stockLevelOf` lanzaría con `min_stock` indefinido si se usara con la vista restringida (hoy inalcanzable); el campo Ganancia muestra de 2 a 4 decimales (el original 2); `<output>` con `role=status` anuncia en cada tecla.
- Pruebas: `renderWithProviders` es síncrono (usar `findBy*`); `mockFetch` no distingue por query, `restore` deshace todos los stubs, y el wrapper `{status, body}` se presta a error (envolver siempre en `{body}`); falta un test propio de redondeo en el borde `x.xxxx5` en `pricing.test.ts`, del 204 en `fetch-mock`, de Escape en un diálogo anidado y de ramas de `stock-dialogs` (solo afirma la lista, no el detalle); ruido de jsdom por `scrollTo`; el test de `formatPercentText` usa `import()` dinámico.
- Diseño: en las pantallas de proveedores, clientes y productos se quitaron las tarjetas de métricas y el botón "Generar SKU" porque no tienen respaldo en la API; confirmar con producto si deben volver (el spec dice que el diseño visual no cambia).

## Backend

### Núcleo (`app/core/`)

- Docstring de `uow.py`: "cualquier uso lanza `RuntimeError`" es inexacto tras el commit: `session.add()` y `session.connection()` lanzan `InvalidRequestError` de SQLAlchemy (el resto sí `RuntimeError`). Ajustar la redacción.
- La salida de `unit_of_work` sin commit no sella la sesión, y el `rollback()` del `finally` puede tapar la excepción original.
- `assert` como control de tipo en `core/errors.py` (en dos puntos): cambiar por `cast` (con `python -O` se pierde la comprobación).
- El handler de 422 devuelve `input` en cada error: las contraseñas de login de más de 128 caracteres y valores como `"nan"` salen en la respuesta. Enmascarar `loc` de contraseña o quitar `input` (con un solo handler es trivial).
- `compute_sale_price` (`modules/catalog/pricing.py`): el `quantize` final corre fuera del `localcontext`, así que falla con `InvalidOperation` si el llamador tiene una precisión global baja; sin tests de NaN, Infinity ni tipos incorrectos.
- `with_row_lock` usa `populate_existing`: con el autoflush activo (lo normal) no pierde cambios pendientes; solo podría hacerlo dentro de un bloque `no_autoflush`. Precisar la advertencia en el docstring de `core/persistence.py`.
- `_blank_to_none` y las constantes `QTY_DIGITS`/`QTY_PLACES` están duplicadas entre `catalog` e `inventory`: llevarlas a `core`.
- Los tests de `tests/catalog/` necesitan la base por el `autouse` de `clean_db`, aunque algunos no la usen (pricing).
- Tests de arquitectura y RLS: el chequeo de políticas es textual (una política `true OR tenant_id = ...` pasaría) y no examina las políticas `TO <rol>`; el snapshot de `tenants` fija saltos de línea e indentación del `pg_get_expr`, y puede fallar ruidosamente al subir de versión de PostgreSQL; la sonda de secuencias hace un commit real (comentarlo); `alembic check` lista las tablas `procrastinate_*` (excluirlas si se usa en CI); un import de `get_settings` dentro de una función en `test_isolation`.

### Catálogo, terceros e inventario

- **Búsqueda sin índice:** `ILIKE '%q%'` sobre nombre, SKU, documento y email hace escaneo secuencial. Con catálogos grandes, índice `pg_trgm` (`modules/{catalog,parties}/repository.py`).
- `create_product` (`catalog/service.py`) descarta `initial_stock` si no se pasa `after_insert`: rechazarlo o quitarlo del service para que no se pierda en silencio.
- Falta un índice único parcial `(tenant_id, product_id) WHERE kind = 'initial'` en `stock_movements` como defensa contra dos stocks iniciales.
- `inventory.service.list_movements` arma un `ProductFull` solo para devolver el 404; usar una consulta de existencia.
- Los esquemas `Update` heredan de `Create` con `type: ignore[assignment]` (viola Liskov; son 7 líneas); los alias `Text20`…`Text2000` se repiten; `digits_only` quita guiones en cualquier posición; `Money`/`Percentage` aceptan `"1_000"` y dígitos árabes porque `Decimal()` es permisivo; `_flush` del service de `parties` usa `assert` como control de flujo; `_category_conflict` ignora su parámetro.
- Porcentaje máximo 999.9999 (por `NUMERIC(7,4)`), frente a 0–1000 del spec: desvío aceptado.
- La auditoría de borrados (`*.deleted`) guarda `data={}`: el spec pide el valor anterior y el nuevo. Guardar al menos el nombre o SKU sin datos personales.
- Borrar una categoría cuenta los productos no borrados (más estricto que "activos" del spec).
- Todo filtro nuevo que revele campos ocultos al cajero debe sumarse a `HIDDEN_PRODUCT_FIELDS` (`catalog/service.py`); no hay verificación automática de que el campo nuevo esté cubierto.
- Aislamiento: ningún repositorio filtra por `tenant_id`, el aislamiento es solo RLS (decisión desde la etapa 0). Si se quiere defensa en profundidad, agregar un filtro explícito.
- Tests: falta un `UPDATE ... SET tenant_id` cruzado en terceros; la aserción del historial es tautológica en el segundo elemento; la suspensión del comercio no se prueba sobre POST, PATCH y DELETE; `admin_db` sin uso en un test; `test_products_api.py` tiene 695 líneas (partirlo); dos `# fmt: skip`.
- El orden de validación de FastAPI devuelve 422 antes que 403 con JSON malformado.

## Etapa 2 (primera tarea real del worker)

- `test_worker` deja filas en `procrastinate_jobs` (`clean_db` excluye `procrastinate_%`).
- Helper de contexto de comercio para tareas: el conector de Procrastinate no pasa por `tenant_session`.

## Etapa 4 (endurecimiento y despliegue)

- 422 devuelve la contraseña enviada: agregar un handler que quite `input`.
- Email completo en `audit_log.data`: decidir la retención.
- `sc_app` tiene escritura sobre `alembic_version`: `REVOKE`.
- Actor obsoleto entre las dos transacciones de una petición.
- El conteo del último dueño ignora `users.is_active`.
- `last_login_at` se registra antes de validar el comercio.
- `forwarded-allow-ips` por fijar en el despliegue real.
- `ip="unknown"` comparte bucket de throttle.
- api/worker con URLs de owner/admin en su entorno: solo `migrate` necesita OWNER; la CLI como servicio de un solo uso.
- Imagen de uv sin fijar.
- `chown -R` duplica la capa: usar `COPY --chown`.
- Sin `restart` ni `healthcheck` en api/worker.
- Puerto 5440 publicado en todas las interfaces.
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

# Deuda técnica de la etapa 0

Puntos diferidos tras la revisión final de la etapa 0, agrupados por la etapa en que deben atenderse.

## Etapa 1 (antes de crear tablas de negocio)

- `core/` importa `modules.identity` (`deps.py`, `audit.py`): mover `AuditLog`, `active_role` y el lookup del principal a un lugar compartido, para no acoplar el núcleo a un módulo.
- Privilegios de secuencias para `sc_admin` con `ALTER DEFAULT PRIVILEGES` en una migración: los volúmenes existentes no re-ejecutan `01-roles.sql`.
- El test de cobertura RLS solo exige al menos una política (una `USING(true)` pasaría): verificar que la política referencia `app.tenant_id`.
- Faltan dos tests de memberships: que un UPDATE no pueda mover una membresía a otro comercio y el caso positivo de DELETE.
- Detalles de código: `require()` sin argumentos siempre pasa; `ROLE_PERMISSIONS` es mutable; `_http_error` busca `type(exc)` exacto; `if tenant_id` debería ser `is not None`; `get_profile` usa `.one()` (pasar a `one_or_none` y responder 401).
- UX de sesión: el logout no muestra "Cerrando…"; el logout sin red deja la cookie viva sin aviso; posible rebote del router tras el login; el selector de comercio muestra el rol crudo; un usuario sin pantallas queda trabado en login; `canAccess` no normaliza la ruta; líneas de más de 100 caracteres en `navigation.ts`; `.tanstack/` sin barra en `.gitignore`.
- Refresh del cliente: hay un refresh extra con el token viejo; segundo intento inmediato con la misma cookie; el test "does not loop" no verifica el segundo intento.
- Si llega 403 `tenant_suspended` a mitad de sesión, la UI queda autenticada mostrando errores.
- CI no corre eslint ni tsc sobre los archivos tocados: agregar `eslint src/api src/auth src/routes src/app.tsx src/components/{navigation.ts,sidebar.tsx,topbar.tsx}`.
- `test_acceptance` (e) no escanea `POST /users`, logins ni headers, y no tiene mutación propia.
- Documentar el patrón `TenantDB` + `require()` como única forma de exponer datos de un comercio.
- Hueco de plan: no hay forma por API de sumar a un comercio un usuario que ya existe en otro (spec §6: un usuario puede pertenecer a varios comercios); resolver con invitaciones.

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

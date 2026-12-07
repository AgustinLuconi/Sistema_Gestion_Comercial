# Arquitectura del backend

Guía corta para escribir un módulo nuevo del backend (FastAPI + SQLAlchemy async + PostgreSQL con RLS).

## Estructura de un módulo

```
backend/app/
  core/                 # infraestructura compartida; no importa ningún módulo
    db.py               # Base, motor, tenant_session (contexto RLS)
    uow.py              # UnitOfWork, unit_of_work
    errors.py           # DomainError y subclases, register_error_handlers
    pagination.py       # PageParams, Page, paginate, total_count, escape_like
    audit.py            # AuditLog, write_audit, audit_event, changed_fields
    persistence.py      # RowLock, with_row_lock, DuplicateKey, flush_unique
  modules/<modulo>/
    models.py           # tablas (SQLAlchemy)
    schemas.py          # entrada y salida de la API (Pydantic)
    repository.py       # consultas y escrituras; recibe la sesión
    service.py          # reglas de negocio; usa repositorios y decide el commit
    router.py           # HTTP: permisos, validación, llamada al service
```

Módulos actuales: `identity` (usuarios, roles, login), `catalog` (productos y categorías), `parties` (proveedores y clientes) e `inventory` (libro de movimientos y saldo de stock; ajusta el saldo solo con el producto bloqueado, vía `catalog.service`).

## Reglas de dependencia

- `core/` no importa `app.modules` (lo verifica `tests/core/test_architecture.py`).
- `service.py`, `repository.py` y `models.py` de un módulo no importan el `router.py` de otro.
- Los módulos se hablan por **funciones de service**, no por las tablas ni los repositorios del otro.
- El **router** no tiene reglas; el **service** no tiene consultas SQLAlchemy; el **repositorio** no decide el commit.
- Sin ciclos entre services: si `inventory.service` usa `catalog.service`, `catalog.service` no puede usar `inventory.service`. Una operación que necesita a los dos en sentido inverso (el alta de producto con stock inicial) se compone en el **router** con un paso extra que el service ejecuta antes de confirmar (`catalog.service.create_product(uow, body, after_insert=...)`), dentro de la misma unidad de trabajo.
- Las dependencias de FastAPI ligadas a la identidad (`Principal`, `get_principal`, `require`, `UowDep`) viven en `app/modules/identity/deps.py`.

## Repository y Unit of Work

Una operación usa **una** unidad de trabajo y **una** transacción, aunque toque varios módulos. `unit_of_work` abre `tenant_session`, que fija `app.tenant_id` y `app.user_id` para RLS. El **commit es explícito**: si el bloque termina sin `await uow.commit()`, o con una excepción, la transacción se revierte. Después de `commit()`, usar la sesión (o `uow.session`) lanza `RuntimeError` (o `InvalidRequestError` de SQLAlchemy en `session.add()` y `session.connection()`). Lo ya cargado sigue legible para armar la respuesta (`expire_on_commit=False`).

Ejemplo (los modelos `Supplier` y `Product` son de la etapa 1; las funciones de `core` existen tal cual):

```python
# modules/parties/repository.py
class SupplierRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, supplier_id: UUID) -> Supplier | None:
        return await self.session.scalar(
            select(Supplier).where(Supplier.id == supplier_id, Supplier.deleted_at.is_(None))
        )

# modules/parties/service.py
async def delete_supplier(uow: UnitOfWork, supplier_id: UUID) -> None:
    repo = SupplierRepository(uow.session)
    supplier = await repo.get(supplier_id)
    if supplier is None:
        raise NotFound("supplier_not_found")
    supplier.deleted_at = utcnow()  # app.core.clock
    await write_audit(
        uow.session, tenant_id=uow.tenant_id, actor_user_id=uow.user_id,
        action="supplier.deleted", entity="supplier", entity_id=str(supplier_id),
    )
    await uow.commit()
```

Bloqueos y claves duplicadas: un repositorio lee con `with_row_lock(stmt, lock)` (`"share"` para referenciar una fila sin que se borre en el medio, `"update"` para cambiarla o borrarla; la lectura bloqueada reemplaza la copia que la sesión ya tuviera cargada: con el autoflush activo no se pierden cambios pendientes, solo dentro de `no_autoflush`) y escribe con `flush_unique(session, {INDICE_UNICO, ...})`, que traduce la violación de esos índices a `DuplicateKey(index)`; el service la convierte en `Conflict("<codigo>")`.

Para auditar cambios: `audit_event(uow, "product.price_changed", "product", product.id, data)` (atajo de `write_audit` con el comercio y el usuario de la unidad de trabajo); `data=changed_fields(old, new, ["cost", "markup"])` guarda `{"cost": {"old": "100.0000", "new": "120.0000"}}` solo con lo que cambió (`Decimal` como texto). `write_audit` escribe en la misma transacción: si la operación se revierte, el registro también.

Fuera de HTTP (CLI, worker, tests) se usa el context manager directamente: `async with unit_of_work(tenant_id=..., user_id=...) as uow: ...`.

## Errores

Los services lanzan `DomainError` con un **código estable** en `snake_case`. `register_error_handlers` (ya llamado en `create_app`) responde `{"detail": "<codigo>"}` con el estado de la clase: `NotFound` 404, `Conflict` 409, `Invalid` 422, `BadRequest` 400. Una subclase de módulo hereda el estado (`class ProductNotFound(NotFound)` → 404). El código no puede llevar valores ni mensajes: `DomainError("costo 12.50")` lanza `ValueError`. Así ningún error revela datos ocultos. El 422 de validación de FastAPI conserva `type`, `loc`, `msg` y `ctx`, pero nunca devuelve `input` (no repite contraseñas ni valores enviados).

## Paginación y búsqueda

```python
# router
params: Annotated[PageParams, Depends()]   # page >= 1, page_size 1..200 (50 por defecto); fuera de rango: 422

# repositorio
stmt = select(Product).where(Product.deleted_at.is_(None)).order_by(Product.name, Product.id)
if q:
    stmt = stmt.where(Product.name.ilike(f"%{escape_like(q)}%", escape="\\"))
items = list((await session.scalars(paginate(stmt, params))).all())
total = await total_count(session, stmt)  # ignora orden y paginación
return Page[ProductOut](items=items, total=total, page=params.page, page_size=params.page_size)
```

Sin `escape_like` (que escapa `\`, `%` y `_`) y sin `escape="\\"`, buscar `%` devolvería todo. El orden debe ser total (terminar en `id`) para que las páginas sean estables.

## Exponer datos de un comercio: `require()` + `UowDep`

Es la **única** forma de leer o escribir datos de un comercio desde la API. `require(...)` valida token, membresía, comercio y permisos (401 sin sesión válida, 403 si falta algún permiso o el comercio está suspendido). `UowDep` abre la unidad de trabajo con el comercio y el usuario del token; tiene alcance `function`, así que la transacción termina antes de enviar la respuesta. El principal se resuelve una sola vez por petición.

```python
@router.delete("/suppliers/{supplier_id}", status_code=204)
async def delete_supplier(
    supplier_id: UUID,
    _: Annotated[Principal, Depends(require(Permission.catalog_manage))],
    uow: UowDep,
) -> None:
    await service.delete_supplier(uow, supplier_id)
```

No se abren sesiones a mano en un router (`tenant_session`, `admin_session`): `admin_session` (rol `sc_admin`, BYPASSRLS) es solo para la CLI y los tests. Toda tabla con `tenant_id` lleva RLS (`enable_tenant_rls` en la migración) y su prueba de aislamiento.

## Tests

`tests/factories.py`: `add_tenant`, `add_member` (contraseña `PASSWORD`), `bearer(member)` y la fixture `api_client` (httpx sobre `create_app()`). Las fábricas solo hacen `flush`; el test confirma con `await admin_db.commit()`. Los tests corren contra PostgreSQL real (`docker compose up -d db`, puerto 5440).

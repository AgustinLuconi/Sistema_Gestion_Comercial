"""Reglas de proveedores y clientes. Cada operación es una unidad de trabajo que confirma aquí."""

from collections.abc import Awaitable, Callable
from typing import Any
from uuid import UUID

from app.core.audit import audit_event, changed_fields
from app.core.clock import utcnow
from app.core.errors import Conflict, Invalid, NotFound
from app.core.pagination import Page, PageParams
from app.core.persistence import DuplicateKey, RowLock
from app.core.uow import UnitOfWork
from app.modules.parties.documents import digits_only, is_valid_cuit, is_valid_dni
from app.modules.parties.models import Customer, DocType, IvaCondition, SortKey, Supplier
from app.modules.parties.repository import (
    CUSTOMER_DOCUMENT_INDEX,
    SUPPLIER_TAX_ID_INDEX,
    CustomerRepository,
    SupplierRepository,
)
from app.modules.parties.schemas import (
    CustomerCreate,
    CustomerOut,
    CustomerUpdate,
    SupplierCreate,
    SupplierOut,
    SupplierUpdate,
)

# Campos cuyo valor puede ir al registro de auditoría. El resto (email, teléfono, dirección,
# notas, nombre, número de documento...) solo se nombra en `changed`, sin valores.
_SUPPLIER_AUDITED = ("tax_id", "category", "payment_terms", "status")
_CUSTOMER_AUDITED = ("doc_type", "iva_condition", "category", "credit_limit", "status")


# --- Documentos --------------------------------------------------------------------------------


def normalize_tax_id(raw: str | None) -> str | None:
    """CUIT del proveedor sin guiones; `invalid_cuit` si no es válido. `None` si no hay."""
    if raw is None:
        return None
    if not is_valid_cuit(raw):
        raise Invalid("invalid_cuit")
    return digits_only(raw)


def normalize_document(
    doc_type: str | None, doc_number: str | None, iva_condition: str
) -> tuple[str | None, str | None]:
    """Valida y normaliza el documento de un cliente (tipo, número) según su condición IVA."""
    if (doc_type is None) != (doc_number is None):
        raise Invalid("document_incomplete")
    number = None
    if doc_type is not None and doc_number is not None:
        if doc_type == DocType.dni:
            if not is_valid_dni(doc_number):
                raise Invalid("invalid_dni")
        elif not is_valid_cuit(doc_number):
            raise Invalid("invalid_cuit")
        number = digits_only(doc_number)
    if iva_condition == IvaCondition.responsable_inscripto and doc_type != DocType.cuit:
        raise Invalid("cuit_required_for_iva_condition")
    return doc_type, number


# --- Proveedores -------------------------------------------------------------------------------

# Edición y borrado leen la fila con FOR UPDATE: un PATCH o DELETE simultáneo espera. Así las
# reglas que combinan lo enviado con lo guardado (documento del cliente) y el `old` de la
# auditoría usan el valor vigente, y nada edita ni vuelve a borrar una fila ya borrada.


async def supplier_exists(
    uow: UnitOfWork, supplier_id: UUID, *, lock: RowLock | None = None
) -> bool:
    """Para otros módulos: el proveedor existe y no está borrado.

    Con `lock`, además bloquea la fila hasta el fin de la transacción: `share` al referenciarlo
    (así no se borra en el medio) y `update` antes de comprobar que nadie lo referencia y
    borrarlo (así nadie lo referencia en el medio).
    """
    return await SupplierRepository(uow.session).get(supplier_id, lock=lock) is not None


async def _get_supplier(
    repo: SupplierRepository, supplier_id: UUID, *, lock: RowLock | None = None
) -> Supplier:
    supplier = await repo.get(supplier_id, lock=lock)
    if supplier is None:
        raise NotFound("supplier_not_found")
    return supplier


def _supplier_conflict(exc: DuplicateKey) -> Conflict:
    assert exc.index == SUPPLIER_TAX_ID_INDEX
    return Conflict("supplier_tax_id_taken")


async def list_suppliers(
    uow: UnitOfWork,
    params: PageParams,
    *,
    q: str | None,
    status: str | None,
    category: str | None,
    sort: SortKey,
) -> Page[SupplierOut]:
    items, total = await SupplierRepository(uow.session).list(
        params, q=q, status=status, category=category, sort=sort
    )
    return Page[SupplierOut](
        items=[SupplierOut.model_validate(i) for i in items],
        total=total,
        page=params.page,
        page_size=params.page_size,
    )


async def get_supplier(uow: UnitOfWork, supplier_id: UUID) -> Supplier:
    return await _get_supplier(SupplierRepository(uow.session), supplier_id)


async def create_supplier(uow: UnitOfWork, data: SupplierCreate) -> Supplier:
    values = data.model_dump()
    values["tax_id"] = normalize_tax_id(values["tax_id"])
    supplier = Supplier(tenant_id=uow.tenant_id, **values)
    try:
        await SupplierRepository(uow.session).add(supplier)
    except DuplicateKey as exc:
        raise _supplier_conflict(exc) from exc
    await audit_event(uow, "supplier.created", "supplier", supplier.id)
    await uow.commit()
    return supplier


async def update_supplier(uow: UnitOfWork, supplier_id: UUID, data: SupplierUpdate) -> Supplier:
    repo = SupplierRepository(uow.session)
    supplier = await _get_supplier(repo, supplier_id, lock="update")
    patch = data.model_dump(exclude_unset=True)
    if "tax_id" in patch:
        patch["tax_id"] = normalize_tax_id(patch["tax_id"])
    await _apply_patch(
        uow, supplier, patch, entity="supplier", audited=_SUPPLIER_AUDITED, repo=repo
    )
    return supplier


# Comprobación de que ningún producto usa al proveedor (`catalog`, que ya depende de `parties`:
# por eso llega por parámetro y no por import). Lanza `Conflict("supplier_in_use")`.
AssertUnreferenced = Callable[[UnitOfWork, UUID], Awaitable[None]]


async def delete_supplier(
    uow: UnitOfWork, supplier_id: UUID, *, assert_unreferenced: AssertUnreferenced
) -> None:
    """Borrado lógico. `assert_unreferenced` es obligatorio: sin él, un llamador (CLI, tarea)
    borraría un proveedor que todavía usan productos. Corre en la misma transacción, con el
    proveedor ya bloqueado `FOR UPDATE`.
    """
    supplier = await _get_supplier(SupplierRepository(uow.session), supplier_id, lock="update")
    await assert_unreferenced(uow, supplier_id)
    supplier.deleted_at = utcnow()
    await audit_event(uow, "supplier.deleted", "supplier", supplier_id)
    await uow.commit()


# --- Clientes ----------------------------------------------------------------------------------


async def customer_exists(
    uow: UnitOfWork, customer_id: UUID, *, lock: RowLock | None = None
) -> bool:
    """Para otros módulos: el cliente existe y no está borrado. Con `lock="share"`, además, no
    se puede borrar hasta el fin de la transacción (por ejemplo, la de una venta)."""
    return await CustomerRepository(uow.session).get(customer_id, lock=lock) is not None


async def _get_customer(
    repo: CustomerRepository, customer_id: UUID, *, lock: RowLock | None = None
) -> Customer:
    customer = await repo.get(customer_id, lock=lock)
    if customer is None:
        raise NotFound("customer_not_found")
    return customer


async def list_customers(
    uow: UnitOfWork,
    params: PageParams,
    *,
    q: str | None,
    status: str | None,
    category: str | None,
    iva_condition: str | None,
    sort: SortKey,
) -> Page[CustomerOut]:
    items, total = await CustomerRepository(uow.session).list(
        params, q=q, status=status, category=category, iva_condition=iva_condition, sort=sort
    )
    return Page[CustomerOut](
        items=[CustomerOut.model_validate(i) for i in items],
        total=total,
        page=params.page,
        page_size=params.page_size,
    )


async def get_customer(uow: UnitOfWork, customer_id: UUID) -> Customer:
    return await _get_customer(CustomerRepository(uow.session), customer_id)


async def create_customer(uow: UnitOfWork, data: CustomerCreate) -> Customer:
    values = data.model_dump()
    values["doc_type"], values["doc_number"] = normalize_document(
        values["doc_type"], values["doc_number"], values["iva_condition"]
    )
    customer = Customer(tenant_id=uow.tenant_id, **values)
    try:
        await CustomerRepository(uow.session).add(customer)
    except DuplicateKey as exc:
        assert exc.index == CUSTOMER_DOCUMENT_INDEX
        raise Conflict("customer_document_taken") from exc
    await audit_event(uow, "customer.created", "customer", customer.id)
    await uow.commit()
    return customer


async def update_customer(uow: UnitOfWork, customer_id: UUID, data: CustomerUpdate) -> Customer:
    repo = CustomerRepository(uow.session)
    customer = await _get_customer(repo, customer_id, lock="update")
    patch = data.model_dump(exclude_unset=True)
    if patch.keys() & {"doc_type", "doc_number", "iva_condition"}:
        # Se valida el documento resultante, no solo lo enviado.
        patch["doc_type"], patch["doc_number"] = normalize_document(
            patch.get("doc_type", customer.doc_type),
            patch.get("doc_number", customer.doc_number),
            patch.get("iva_condition", customer.iva_condition),
        )
    await _apply_patch(
        uow, customer, patch, entity="customer", audited=_CUSTOMER_AUDITED, repo=repo
    )
    return customer


async def delete_customer(uow: UnitOfWork, customer_id: UUID) -> None:
    customer = await _get_customer(CustomerRepository(uow.session), customer_id, lock="update")
    customer.deleted_at = utcnow()
    await audit_event(uow, "customer.deleted", "customer", customer_id)
    await uow.commit()


# --- Común -------------------------------------------------------------------------------------


async def _apply_patch(
    uow: UnitOfWork,
    row: Supplier | Customer,
    patch: dict[str, Any],
    *,
    entity: str,
    audited: tuple[str, ...],
    repo: SupplierRepository | CustomerRepository,
) -> None:
    """Aplica los campos que cambian, audita y confirma. Sin cambios, no escribe nada."""
    old = {field: getattr(row, field) for field in patch}
    new = {field: value for field, value in patch.items() if value != old[field]}
    if new:
        for field, value in new.items():
            setattr(row, field, value)
        row.updated_at = utcnow()
        try:
            await repo.flush()
        except DuplicateKey as exc:
            if isinstance(row, Supplier):
                raise _supplier_conflict(exc) from exc
            raise Conflict("customer_document_taken") from exc
        # Solo se copian valores de `audited`; del resto se registra únicamente el nombre.
        tracked = [f for f in audited if f in new]
        await audit_event(
            uow,
            f"{entity}.updated",
            entity,
            row.id,
            {
                "changed": sorted(new),
                "diff": changed_fields(
                    {f: old[f] for f in tracked}, {f: new[f] for f in tracked}, tracked
                ),
            },
        )
    await uow.commit()

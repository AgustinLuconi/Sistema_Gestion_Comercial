"""HTTP de proveedores y clientes: permisos, parámetros y llamada al service."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status

from app.core.pagination import Page, PageParams
from app.core.permissions import Permission
from app.modules.catalog import service as catalog_service
from app.modules.identity.deps import Principal, UowDep, require
from app.modules.parties import service
from app.modules.parties.models import CustomerCategory, IvaCondition, SortKey, Status
from app.modules.parties.schemas import (
    CustomerCreate,
    CustomerOut,
    CustomerUpdate,
    SupplierCreate,
    SupplierOut,
    SupplierUpdate,
)

# `q`: máximo 100 caracteres (acota el costo del `ILIKE`) y sin NUL, que PostgreSQL no admite.
SearchQ = Annotated[str | None, Query(max_length=100, pattern=r"^[^\x00]*$")]
StatusFilter = Annotated[Status | None, Query(alias="status")]
Sort = Annotated[SortKey, Query()]

router = APIRouter()
suppliers = APIRouter(prefix="/suppliers", tags=["suppliers"])
customers = APIRouter(prefix="/customers", tags=["customers"])

Manage = Depends(require(Permission.catalog_manage))
Read = Depends(require(Permission.catalog_read))


# --- Proveedores (todo con catalog.manage) -----------------------------------------------------


@suppliers.get("", response_model=Page[SupplierOut])
async def list_suppliers(
    _: Annotated[Principal, Manage],
    uow: UowDep,
    params: Annotated[PageParams, Depends()],
    q: SearchQ = None,
    status_filter: StatusFilter = None,
    category: Annotated[str | None, Query(max_length=100, pattern=r"^[^\x00]*$")] = None,
    sort: Sort = "name",
) -> Page[SupplierOut]:
    return await service.list_suppliers(
        uow, params, q=_q(q), status=status_filter, category=category, sort=sort
    )


@suppliers.post("", response_model=SupplierOut, status_code=status.HTTP_201_CREATED)
async def create_supplier(
    body: SupplierCreate, _: Annotated[Principal, Manage], uow: UowDep
) -> SupplierOut:
    return SupplierOut.model_validate(await service.create_supplier(uow, body))


@suppliers.get("/{supplier_id}", response_model=SupplierOut)
async def get_supplier(
    supplier_id: UUID, _: Annotated[Principal, Manage], uow: UowDep
) -> SupplierOut:
    return SupplierOut.model_validate(await service.get_supplier(uow, supplier_id))


@suppliers.patch("/{supplier_id}", response_model=SupplierOut)
async def update_supplier(
    supplier_id: UUID, body: SupplierUpdate, _: Annotated[Principal, Manage], uow: UowDep
) -> SupplierOut:
    return SupplierOut.model_validate(await service.update_supplier(uow, supplier_id, body))


@suppliers.delete("/{supplier_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_supplier(
    supplier_id: UUID, _: Annotated[Principal, Manage], uow: UowDep
) -> Response:
    # En la misma transacción: bloquea al proveedor y comprueba que ningún producto lo use.
    await catalog_service.assert_supplier_unreferenced(uow, supplier_id)
    await service.delete_supplier(uow, supplier_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Clientes (lectura con catalog.read; escritura con catalog.manage) -------------------------


@customers.get("", response_model=Page[CustomerOut])
async def list_customers(
    _: Annotated[Principal, Read],
    uow: UowDep,
    params: Annotated[PageParams, Depends()],
    q: SearchQ = None,
    status_filter: StatusFilter = None,
    category: CustomerCategory | None = None,
    iva_condition: IvaCondition | None = None,
    sort: Sort = "name",
) -> Page[CustomerOut]:
    return await service.list_customers(
        uow,
        params,
        q=_q(q),
        status=status_filter,
        category=category,
        iva_condition=iva_condition,
        sort=sort,
    )


@customers.post("", response_model=CustomerOut, status_code=status.HTTP_201_CREATED)
async def create_customer(
    body: CustomerCreate, _: Annotated[Principal, Manage], uow: UowDep
) -> CustomerOut:
    return CustomerOut.model_validate(await service.create_customer(uow, body))


@customers.get("/{customer_id}", response_model=CustomerOut)
async def get_customer(
    customer_id: UUID, _: Annotated[Principal, Read], uow: UowDep
) -> CustomerOut:
    return CustomerOut.model_validate(await service.get_customer(uow, customer_id))


@customers.patch("/{customer_id}", response_model=CustomerOut)
async def update_customer(
    customer_id: UUID, body: CustomerUpdate, _: Annotated[Principal, Manage], uow: UowDep
) -> CustomerOut:
    return CustomerOut.model_validate(await service.update_customer(uow, customer_id, body))


@customers.delete("/{customer_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_customer(
    customer_id: UUID, _: Annotated[Principal, Manage], uow: UowDep
) -> Response:
    await service.delete_customer(uow, customer_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _q(q: str | None) -> str | None:
    """Texto de búsqueda sin espacios en los bordes; vacío es "sin búsqueda"."""
    return q.strip() or None if q else None


router.include_router(suppliers)
router.include_router(customers)

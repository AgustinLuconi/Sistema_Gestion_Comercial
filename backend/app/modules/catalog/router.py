"""HTTP de categorías y productos: permisos, parámetros y llamada al service."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response, status

from app.core.pagination import Page, PageParams
from app.core.permissions import Permission
from app.modules.catalog import service
from app.modules.catalog.models import (
    CategorySortKey,
    Product,
    ProductSortKey,
    Status,
    StockLevel,
)
from app.modules.catalog.schemas import (
    CategoryCreate,
    CategoryOut,
    CategoryUpdate,
    ProductCreate,
    ProductFull,
    ProductRestricted,
    ProductUpdate,
)
from app.modules.identity.deps import Principal, UowDep, require
from app.modules.inventory import service as inventory_service

# `q`: máximo 100 caracteres (acota el costo del `ILIKE`) y sin NUL, que PostgreSQL no admite.
SearchQ = Annotated[str | None, Query(max_length=100, pattern=r"^[^\x00]*$")]

router = APIRouter()
categories = APIRouter(prefix="/categories", tags=["categories"])
products = APIRouter(prefix="/products", tags=["products"])

Manage = Depends(require(Permission.catalog_manage))
Read = Depends(require(Permission.catalog_read))


async def _product_reader(request: Request, principal: Annotated[Principal, Read]) -> bool:
    """`True` si el principal ve el producto completo.

    Para la vista restringida rechaza (400) ordenar o filtrar por campos ocultos mirando la
    query cruda: corre antes que la validación de los parámetros, así que un filtro oculto
    vacío o inválido también da 400 y no un 422 con su valor.
    """
    full = service.sees_full_product(principal.permissions)
    service.check_product_query(
        full=full,
        sorts=request.query_params.getlist("sort"),
        params=request.query_params.keys(),
    )
    return full


FullView = Annotated[bool, Depends(_product_reader)]


# --- Categorías (lectura con catalog.read; escritura con catalog.manage) -----------------------


@categories.get("", response_model=Page[CategoryOut])
async def list_categories(
    _: Annotated[Principal, Read],
    uow: UowDep,
    params: Annotated[PageParams, Depends()],
    q: SearchQ = None,
    sort: CategorySortKey = "name",
) -> Page[CategoryOut]:
    return await service.list_categories(uow, params, q=_q(q), sort=sort)


@categories.post("", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
async def create_category(
    body: CategoryCreate, _: Annotated[Principal, Manage], uow: UowDep
) -> CategoryOut:
    return CategoryOut.model_validate(await service.create_category(uow, body))


@categories.get("/{category_id}", response_model=CategoryOut)
async def get_category(
    category_id: UUID, _: Annotated[Principal, Read], uow: UowDep
) -> CategoryOut:
    return CategoryOut.model_validate(await service.get_category(uow, category_id))


@categories.patch("/{category_id}", response_model=CategoryOut)
async def update_category(
    category_id: UUID, body: CategoryUpdate, _: Annotated[Principal, Manage], uow: UowDep
) -> CategoryOut:
    return CategoryOut.model_validate(await service.update_category(uow, category_id, body))


@categories.delete("/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_category(
    category_id: UUID, _: Annotated[Principal, Manage], uow: UowDep
) -> Response:
    await service.delete_category(uow, category_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Productos (lectura con catalog.read en vista según permiso; escritura catalog.manage) ----


@products.get("", response_model=Page[ProductFull] | Page[ProductRestricted])
async def list_products(
    full: FullView,
    uow: UowDep,
    params: Annotated[PageParams, Depends()],
    q: SearchQ = None,
    category_id: UUID | None = None,
    status_filter: Annotated[Status | None, Query(alias="status")] = None,
    supplier_id: Annotated[UUID | None, Query(description="Solo con catalog.manage.")] = None,
    stock_level: Annotated[StockLevel | None, Query(description="Solo con catalog.manage.")] = None,
    sort: Annotated[
        ProductSortKey, Query(description="`cost` y `markup_pct` solo con catalog.manage.")
    ] = "name",
) -> Page[ProductFull] | Page[ProductRestricted]:
    return await service.list_products(
        uow,
        params,
        full=full,
        q=_q(q),
        category_id=category_id,
        status=status_filter,
        supplier_id=supplier_id,
        stock_level=stock_level,
        sort=sort,
    )


@products.post("", response_model=ProductFull, status_code=status.HTTP_201_CREATED)
async def create_product(
    body: ProductCreate, principal: Annotated[Principal, Manage], uow: UowDep
) -> ProductFull:
    # El stock inicial se registra con `inventory` dentro de la misma unidad de trabajo, antes
    # de confirmar el alta: si el movimiento falla, el producto no queda creado.
    async def record_initial_stock(product: Product) -> None:
        await inventory_service.record_initial_stock(
            uow, principal.user_id, product.id, body.initial_stock
        )

    product = await service.create_product(uow, body, after_insert=record_initial_stock)
    return ProductFull.model_validate(product)


@products.get("/{product_id}", response_model=ProductFull | ProductRestricted)
async def get_product(
    product_id: UUID, full: FullView, uow: UowDep
) -> ProductFull | ProductRestricted:
    return await service.get_product(uow, product_id, full=full)


@products.patch("/{product_id}", response_model=ProductFull)
async def update_product(
    product_id: UUID, body: ProductUpdate, _: Annotated[Principal, Manage], uow: UowDep
) -> ProductFull:
    return ProductFull.model_validate(await service.update_product(uow, product_id, body))


@products.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_product(
    product_id: UUID, _: Annotated[Principal, Manage], uow: UowDep
) -> Response:
    await service.delete_product(uow, product_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _q(q: str | None) -> str | None:
    """Texto de búsqueda sin espacios en los bordes; vacío es "sin búsqueda"."""
    return q.strip() or None if q else None


router.include_router(categories)
router.include_router(products)

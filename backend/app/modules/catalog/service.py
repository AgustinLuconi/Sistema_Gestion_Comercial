"""Reglas de categorías y productos. Cada operación de la API es una unidad de trabajo que
confirma aquí; las funciones para otros módulos (`get_product_for_update`, `apply_stock_delta`,
`assert_supplier_unreferenced`) no confirman: lo hace quien las llama.
"""

from collections.abc import Awaitable, Callable, Collection, Iterable
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from uuid import UUID

from app.core.audit import audit_event, changed_fields
from app.core.clock import utcnow
from app.core.errors import BadRequest, Conflict, Invalid, NotFound
from app.core.pagination import Page, PageParams
from app.core.permissions import Permission
from app.core.persistence import DuplicateKey
from app.core.uow import UnitOfWork
from app.modules.catalog.models import (
    MONEY_DIGITS,
    MONEY_PLACES,
    PERCENTAGES,
    QTY_DIGITS,
    QTY_PLACES,
    Category,
    CategorySortKey,
    Product,
    ProductSortKey,
    Status,
    StockLevel,
)
from app.modules.catalog.pricing import compute_sale_price
from app.modules.catalog.repository import CategoryRepository, ProductRepository
from app.modules.catalog.schemas import (
    CategoryCreate,
    CategoryOut,
    CategoryUpdate,
    ProductCreate,
    ProductFull,
    ProductRestricted,
    ProductUpdate,
    product_view,
    restricted_product,
)
from app.modules.parties.service import supplier_exists

# Campos que el precio usa; un cambio en cualquiera lo recalcula y se audita con valores.
PRICE_INPUTS = ("cost", *PERCENTAGES)
_PRICE_AUDITED = (*PRICE_INPUTS, "sale_price")
# Otros campos cuyo valor va al registro de `product.updated` (solo lo ve catalog.manage).
_UPDATE_AUDITED = ("sku", "category_id", "supplier_id", "status", "min_stock", "max_stock")

# Campos que la vista restringida no muestra: no se puede ordenar ni filtrar por ellos.
HIDDEN_PRODUCT_FIELDS = frozenset(
    {*PRICE_INPUTS, "supplier_id", "min_stock", "max_stock", "stock_level"}
)

# Paso extra del alta de producto, en la misma transacción y antes de confirmar. Lo usa el router
# para registrar el stock inicial en `inventory` sin que `catalog` dependa de ese módulo.
ProductHook = Callable[[Product], Awaitable[object]]

_MAX_MONEY = Decimal(10) ** (MONEY_DIGITS - MONEY_PLACES) - Decimal(1).scaleb(-MONEY_PLACES)
_MAX_QTY = Decimal(10) ** (QTY_DIGITS - QTY_PLACES) - Decimal(1).scaleb(-QTY_PLACES)
_QTY_QUANTUM = Decimal(1).scaleb(-QTY_PLACES)
_MONEY_QUANTUM = Decimal(1).scaleb(-MONEY_PLACES)


# --- Vista según permisos ----------------------------------------------------------------------


def sees_full_product(permissions: Collection[Permission]) -> bool:
    """`catalog.manage` ve el producto completo; el resto, la vista restringida."""
    return Permission.catalog_manage in permissions


def check_product_query(*, full: bool, sorts: Iterable[str], params: Iterable[str]) -> None:
    """Para la vista restringida, rechaza ordenar o filtrar por un campo oculto.

    Recibe los valores crudos de la query (antes de validarlos), así que un parámetro oculto
    presente, aunque vacío o inválido, da `400` y no un `422` que repita su valor.
    """
    if full:
        return
    if any(sort.removeprefix("-") in HIDDEN_PRODUCT_FIELDS for sort in sorts):
        raise BadRequest("sort_not_allowed")
    if any(param in HIDDEN_PRODUCT_FIELDS for param in params):
        raise BadRequest("filter_not_allowed")


# --- Categorías --------------------------------------------------------------------------------


def _category_conflict(exc: DuplicateKey) -> Conflict:
    return Conflict("category_name_taken")


async def _get_category(repo: CategoryRepository, category_id: UUID, **kw: Any) -> Category:
    category = await repo.get(category_id, **kw)
    if category is None:
        raise NotFound("category_not_found")
    return category


async def list_categories(
    uow: UnitOfWork, params: PageParams, *, q: str | None, sort: CategorySortKey
) -> Page[CategoryOut]:
    items, total = await CategoryRepository(uow.session).list(params, q=q, sort=sort)
    return Page[CategoryOut](
        items=[CategoryOut.model_validate(i) for i in items],
        total=total,
        page=params.page,
        page_size=params.page_size,
    )


async def get_category(uow: UnitOfWork, category_id: UUID) -> Category:
    return await _get_category(CategoryRepository(uow.session), category_id)


async def create_category(uow: UnitOfWork, data: CategoryCreate) -> Category:
    category = Category(tenant_id=uow.tenant_id, name=data.name)
    try:
        await CategoryRepository(uow.session).add(category)
    except DuplicateKey as exc:
        raise _category_conflict(exc) from exc
    await audit_event(uow, "category.created", "category", category.id)
    await uow.commit()
    return category


async def update_category(uow: UnitOfWork, category_id: UUID, data: CategoryUpdate) -> Category:
    repo = CategoryRepository(uow.session)
    # FOR UPDATE: otro PATCH o un DELETE simultáneo espera; así `old` es el valor vigente y no se
    # edita una categoría que se borró en el medio (al re-leerla, ya no cumple el filtro).
    category = await _get_category(repo, category_id, lock="update")
    if data.name is not None and data.name != category.name:
        old = category.name
        category.name = data.name
        category.updated_at = utcnow()
        try:
            await repo.flush()
        except DuplicateKey as exc:
            raise _category_conflict(exc) from exc
        await audit_event(
            uow,
            "category.updated",
            "category",
            category.id,
            changed_fields({"name": old}, {"name": data.name}, ["name"]),
        )
    await uow.commit()
    return category


async def delete_category(uow: UnitOfWork, category_id: UUID) -> None:
    # FOR UPDATE: un alta de producto en esta categoría (que la toma FOR SHARE) espera, y luego
    # la ve borrada; o termina antes y entonces aquí se ve su producto.
    category = await _get_category(CategoryRepository(uow.session), category_id, lock="update")
    if await ProductRepository(uow.session).any_in_category(category_id):
        raise Conflict("category_in_use")
    category.deleted_at = utcnow()
    # Qué se borró, para que el registro se entienda sin la fila (no son datos personales).
    await audit_event(uow, "category.deleted", "category", category_id, {"name": category.name})
    await uow.commit()


# --- Productos ---------------------------------------------------------------------------------


async def _get_product(repo: ProductRepository, product_id: UUID, **kw: Any) -> Product:
    product = await repo.get(product_id, **kw)
    if product is None:
        raise NotFound("product_not_found")
    return product


async def _check_category(uow: UnitOfWork, category_id: UUID) -> None:
    """La categoría del cuerpo existe; FOR SHARE para que no se borre antes de confirmar."""
    if await CategoryRepository(uow.session).get(category_id, lock="share") is None:
        raise Invalid("category_not_found")


async def _check_supplier(uow: UnitOfWork, supplier_id: UUID | None) -> None:
    if supplier_id is not None and not await supplier_exists(uow, supplier_id, lock="share"):
        raise Invalid("supplier_not_found")


def _check_stock_range(min_stock: Decimal | None, max_stock: Decimal | None) -> None:
    if min_stock is not None and max_stock is not None and max_stock < min_stock:
        raise Invalid("invalid_stock_range")


def _sale_price(values: dict[str, Decimal]) -> Decimal:
    price = compute_sale_price(*(values[f] for f in PRICE_INPUTS))
    if price > _MAX_MONEY:  # no entra en NUMERIC(14,4)
        raise Invalid("sale_price_out_of_range")
    return price


async def list_products(
    uow: UnitOfWork,
    params: PageParams,
    *,
    full: bool,
    q: str | None,
    category_id: UUID | None,
    status: str | None,
    supplier_id: UUID | None,
    stock_level: StockLevel | None,
    sort: ProductSortKey,
) -> Page[ProductFull] | Page[ProductRestricted]:
    filters = [
        name for name, v in (("supplier_id", supplier_id), ("stock_level", stock_level)) if v
    ]
    check_product_query(full=full, sorts=[sort], params=filters)
    items, total = await ProductRepository(uow.session).list(
        params,
        q=q,
        category_id=category_id,
        status=status,
        supplier_id=supplier_id,
        stock_level=stock_level,
        sort=sort,
    )
    paging = {"total": total, "page": params.page, "page_size": params.page_size}
    if full:
        return Page[ProductFull](items=[ProductFull.model_validate(i) for i in items], **paging)
    return Page[ProductRestricted](items=[restricted_product(i) for i in items], **paging)


async def get_product(
    uow: UnitOfWork, product_id: UUID, *, full: bool
) -> ProductFull | ProductRestricted:
    product = await _get_product(ProductRepository(uow.session), product_id)
    return product_view(product, full=full)


async def create_product(
    uow: UnitOfWork, data: ProductCreate, *, after_insert: ProductHook | None = None
) -> Product:
    """Da de alta el producto con saldo 0. `after_insert` corre antes de confirmar: si falla,
    no queda nada (ni el producto ni su auditoría).

    `initial_stock > 0` exige `after_insert` (quien registra el movimiento inicial): sin él, el
    stock se perdería en silencio, así que se rechaza como error de programación.
    """
    if data.initial_stock > 0 and after_insert is None:
        raise ValueError("create_product: initial_stock > 0 requiere after_insert")
    values = data.model_dump(exclude={"initial_stock"})
    await _check_category(uow, data.category_id)
    await _check_supplier(uow, data.supplier_id)
    _check_stock_range(data.min_stock, data.max_stock)
    product = Product(
        tenant_id=uow.tenant_id,
        **values,
        sale_price=_sale_price(values),
        stock_quantity=Decimal(0).quantize(_QTY_QUANTUM),  # nace en 0; cambia por movimientos
    )
    try:
        await ProductRepository(uow.session).add(product)
    except DuplicateKey as exc:
        raise Conflict("sku_taken") from exc
    await audit_event(uow, "product.created", "product", product.id)
    if after_insert is not None:
        await after_insert(product)
    await uow.commit()
    return product


async def update_product(uow: UnitOfWork, product_id: UUID, data: ProductUpdate) -> Product:
    repo = ProductRepository(uow.session)
    # FOR UPDATE: el precio se calcula desde esta lectura y el ORM escribe solo lo que cambia;
    # sin el bloqueo, dos PATCH simultáneos (costo y markup) guardarían un precio que no sale de
    # la fórmula, auditarían un `old` viejo, y un PATCH podría editar un producto ya borrado.
    product = await _get_product(repo, product_id, lock="update")
    patch = data.model_dump(exclude_unset=True)
    old = {field: getattr(product, field) for field in (*patch, "sale_price")}
    new = {field: value for field, value in patch.items() if value != old[field]}

    if "category_id" in new:
        await _check_category(uow, new["category_id"])
    if "supplier_id" in new:
        await _check_supplier(uow, new["supplier_id"])
    _check_stock_range(
        new.get("min_stock", product.min_stock), new.get("max_stock", product.max_stock)
    )
    if new.keys() & set(PRICE_INPUTS):
        price = _sale_price({f: new.get(f, getattr(product, f)) for f in PRICE_INPUTS})
        if price != product.sale_price:
            new["sale_price"] = price

    if new:
        for field, value in new.items():
            setattr(product, field, value)
        product.updated_at = utcnow()
        try:
            await repo.flush()
        except DuplicateKey as exc:
            raise Conflict("sku_taken") from exc
        await _audit_product_changes(uow, product.id, old, new)
    await uow.commit()
    return product


async def _audit_product_changes(
    uow: UnitOfWork, product_id: UUID, old: dict[str, Any], new: dict[str, Any]
) -> None:
    price_fields = [f for f in _PRICE_AUDITED if f in new]
    if price_fields:
        await audit_event(
            uow,
            "product.price_changed",
            "product",
            product_id,
            changed_fields(
                {f: old[f] for f in price_fields}, {f: new[f] for f in price_fields}, price_fields
            ),
        )
    other = sorted(set(new) - set(_PRICE_AUDITED))
    if other:
        tracked = [f for f in _UPDATE_AUDITED if f in new]
        await audit_event(
            uow,
            "product.updated",
            "product",
            product_id,
            {
                "changed": other,
                "diff": changed_fields(
                    {f: old[f] for f in tracked}, {f: new[f] for f in tracked}, tracked
                ),
            },
        )


async def delete_product(uow: UnitOfWork, product_id: UUID) -> None:
    product = await _get_product(ProductRepository(uow.session), product_id, lock="update")
    product.deleted_at = utcnow()
    # Qué se borró, para que el registro se entienda sin la fila (no son datos personales).
    await audit_event(
        uow, "product.deleted", "product", product_id, {"sku": product.sku, "name": product.name}
    )
    await uow.commit()


# --- Para otros módulos (no confirman) ---------------------------------------------------------


async def assert_product_exists(uow: UnitOfWork, product_id: UUID) -> None:
    """`404 product_not_found` si el producto no existe, es de otro comercio o está borrado."""
    if not await ProductRepository(uow.session).exists(product_id):
        raise NotFound("product_not_found")


async def get_product_for_update(uow: UnitOfWork, product_id: UUID) -> Product:
    """El producto bloqueado (`FOR UPDATE`) hasta el fin de la transacción.

    `product_not_found` si no existe, es de otro comercio o está borrado.
    """
    return await _get_product(ProductRepository(uow.session), product_id, lock="update")


async def apply_stock_delta(
    uow: UnitOfWork, product_id: UUID, delta: Decimal, *, allow_inactive: bool = False
) -> Decimal:
    """Suma `delta` al saldo del producto (bloqueado) y devuelve el saldo nuevo.

    `409 product_not_available` si está inactivo (salvo `allow_inactive`, para devolver al stock
    lo de una venta anulada); `409 insufficient_stock` si el saldo quedaría
    negativo; `422 invalid_quantity` si `delta` no es finito o tiene más de 3 decimales;
    `422 stock_out_of_range` si el saldo no entra en NUMERIC(14,3).
    """
    if not delta.is_finite() or delta != delta.quantize(_QTY_QUANTUM):
        raise Invalid("invalid_quantity")
    product = await get_product_for_update(uow, product_id)
    if product.status != Status.active and not allow_inactive:
        raise Conflict("product_not_available")
    balance = (product.stock_quantity + delta).quantize(_QTY_QUANTUM)
    if balance < 0:
        raise Conflict("insufficient_stock")
    if balance > _MAX_QTY:
        raise Invalid("stock_out_of_range")
    product.stock_quantity = balance
    product.updated_at = utcnow()
    await ProductRepository(uow.session).flush()
    return balance


async def set_cost_from_purchase(uow: UnitOfWork, product_id: UUID, cost: Decimal) -> bool:
    """Para `purchasing`: fija el costo (en pesos) de una recepción y recalcula el precio de
    venta, auditado como cualquier cambio de precio. Devuelve si algo cambió. No confirma.

    `404 product_not_found`; `422 sale_price_out_of_range`; `422 invalid_cost` si el costo no
    entra en NUMERIC(14,4).
    """
    if not cost.is_finite() or cost < 0 or cost > _MAX_MONEY:
        raise Invalid("invalid_cost")
    cost = cost.quantize(_MONEY_QUANTUM, rounding=ROUND_HALF_UP)
    repo = ProductRepository(uow.session)
    product = await _get_product(repo, product_id, lock="update")
    if cost == product.cost:
        return False
    old = {"cost": product.cost, "sale_price": product.sale_price}
    new: dict[str, Any] = {"cost": cost}
    price = _sale_price({f: new.get(f, getattr(product, f)) for f in PRICE_INPUTS})
    if price != product.sale_price:
        new["sale_price"] = price
    for field, value in new.items():
        setattr(product, field, value)
    product.updated_at = utcnow()
    await repo.flush()
    await _audit_product_changes(uow, product.id, old, new)
    return True


async def assert_supplier_unreferenced(uow: UnitOfWork, supplier_id: UUID) -> None:
    """`409 supplier_in_use` si algún producto no borrado usa al proveedor.

    Bloquea al proveedor (`FOR UPDATE`) hasta el fin de la transacción, que debe ser la del
    borrado: así ningún alta de producto (que lo toma `FOR SHARE`) lo referencia en el medio.
    """
    await supplier_exists(uow, supplier_id, lock="update")
    if await ProductRepository(uow.session).any_from_supplier(supplier_id):
        raise Conflict("supplier_in_use")

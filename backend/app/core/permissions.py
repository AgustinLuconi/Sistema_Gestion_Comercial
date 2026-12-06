from collections.abc import Mapping
from enum import StrEnum
from types import MappingProxyType


class Role(StrEnum):
    owner = "owner"
    admin = "admin"
    cashier = "cashier"


class Permission(StrEnum):
    catalog_read = "catalog.read"
    sales_create = "sales.create"
    cash_own = "cash.own"
    cash_all = "cash.all"
    sales_void = "sales.void"
    catalog_manage = "catalog.manage"
    purchasing_manage = "purchasing.manage"
    reports_view = "reports.view"
    settings_manage = "settings.manage"
    users_manage = "users.manage"


_CASHIER = frozenset({Permission.catalog_read, Permission.sales_create, Permission.cash_own})
_ADMIN = _CASHIER | frozenset(
    {
        Permission.cash_all,
        Permission.sales_void,
        Permission.catalog_manage,
        Permission.purchasing_manage,
        Permission.reports_view,
    }
)
_OWNER = _ADMIN | frozenset({Permission.settings_manage, Permission.users_manage})

# Solo lectura: un cambio en tiempo de ejecución daría permisos a todos los usuarios del rol.
ROLE_PERMISSIONS: Mapping[Role, frozenset[Permission]] = MappingProxyType(
    {
        Role.cashier: _CASHIER,
        Role.admin: _ADMIN,
        Role.owner: _OWNER,
    }
)


def permissions_for(role: Role) -> frozenset[Permission]:
    return ROLE_PERMISSIONS[role]

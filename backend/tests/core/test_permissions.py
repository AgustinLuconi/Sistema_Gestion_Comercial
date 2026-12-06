import pytest

from app.core.permissions import ROLE_PERMISSIONS, Permission, Role, permissions_for
from app.modules.identity.deps import require


def test_role_permissions_match_spec_table() -> None:
    cashier = {Permission.catalog_read, Permission.sales_create, Permission.cash_own}
    admin_extra = {
        Permission.cash_all,
        Permission.sales_void,
        Permission.catalog_manage,
        Permission.purchasing_manage,
        Permission.reports_view,
    }
    owner_extra = {Permission.settings_manage, Permission.users_manage}

    assert permissions_for(Role.cashier) == cashier
    assert permissions_for(Role.admin) == cashier | admin_extra
    assert permissions_for(Role.owner) == cashier | admin_extra | owner_extra

    assert Permission.users_manage not in permissions_for(Role.cashier)
    assert Permission.reports_view not in permissions_for(Role.cashier)
    assert Permission.catalog_manage not in permissions_for(Role.cashier)
    assert Permission.users_manage not in permissions_for(Role.admin)
    assert Permission.settings_manage not in permissions_for(Role.admin)


def test_permission_values_are_dotted_strings() -> None:
    assert {p.value for p in Permission} == {
        "catalog.read",
        "sales.create",
        "cash.own",
        "cash.all",
        "sales.void",
        "catalog.manage",
        "purchasing.manage",
        "reports.view",
        "settings.manage",
        "users.manage",
    }
    assert {r.value for r in Role} == {"owner", "admin", "cashier"}


def test_require_without_permissions_is_rejected() -> None:
    with pytest.raises(ValueError):
        require()


def test_role_permissions_is_read_only() -> None:
    with pytest.raises(TypeError):
        ROLE_PERMISSIONS[Role.cashier] = frozenset(Permission)  # type: ignore[index]

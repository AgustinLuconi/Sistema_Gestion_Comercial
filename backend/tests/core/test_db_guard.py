import pytest

from tests.db_guard import assert_test_database


def test_guard_rejects_non_test_database() -> None:
    with pytest.raises(RuntimeError, match="_test"):
        assert_test_database("postgresql+psycopg://sc_admin:x@localhost:5440/sistema_comercial")


def test_guard_accepts_test_database() -> None:
    assert_test_database("postgresql+psycopg://sc_admin:x@localhost:5440/sistema_comercial_test")

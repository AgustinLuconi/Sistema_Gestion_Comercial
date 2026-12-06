import os

os.environ.setdefault("ENVIRONMENT", "test")
os.environ.setdefault("COOKIE_SECURE", "false")
os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg://sc_app:sc_app_dev@localhost:5440/sistema_comercial_test"
)
os.environ.setdefault(
    "DATABASE_OWNER_URL",
    "postgresql+psycopg://sc_owner:sc_owner_dev@localhost:5440/sistema_comercial_test",
)
os.environ.setdefault(
    "DATABASE_ADMIN_URL",
    "postgresql+psycopg://sc_admin:sc_admin_dev@localhost:5440/sistema_comercial_test",
)
os.environ.setdefault("JWT_SECRET", "test-secret-only-for-tests-0123456789abcdef")

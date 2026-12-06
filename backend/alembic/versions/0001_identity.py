"""Identidad: comercios, usuarios, membresías, sesiones, intentos de login y auditoría, con RLS.

Revision ID: 0001_identity
Revises:
Create Date: 2026-12-05

Permisos: los privilegios por defecto de `docker/db/init/01-roles.sql` dan a `sc_app`
SELECT/INSERT/UPDATE/DELETE sobre toda tabla que cree `sc_owner`, así que las restricciones de
escritura se quitan aquí con REVOKE explícitos. Esos mismos privilegios por defecto no dan a
`sc_admin` las secuencias, y el CLI de operador escribe `audit_log`: se conceden aquí.

RLS dentro de RLS: la política de `tenants` consulta `memberships`, y esa subconsulta se
evalúa con el rol que consulta, o sea, filtrada a su vez por la política de `memberships`.
Funciona porque `memberships` deja ver las filas con `user_id = app.user_id`. La política de
`memberships` no debe consultar `tenants`: PostgreSQL lo rechazaría por recursión infinita.
"""

from collections.abc import Sequence
from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op
from app.core.rls import CURRENT_TENANT_ID, CURRENT_USER_ID, enable_tenant_rls

revision: str = "0001_identity"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID_PK = sa.text("gen_random_uuid()")
NOW = sa.text("now()")


def _created_at() -> sa.Column[datetime]:
    return sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False)


def upgrade() -> None:
    op.create_table(
        "tenants",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default="active", nullable=False),
        _created_at(),
        sa.CheckConstraint("slug ~ '^[a-z0-9-]{3,40}$'", name=op.f("ck_tenants_slug_format")),
        sa.CheckConstraint("status IN ('active', 'suspended')", name=op.f("ck_tenants_status")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_tenants")),
        sa.UniqueConstraint("slug", name=op.f("uq_tenants_slug")),
    )

    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("email", sa.Text(), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        _created_at(),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_users")),
    )
    op.create_index(
        "uq_users_lower_email", "users", [sa.literal_column("lower(email)")], unique=True
    )

    op.create_table(
        "memberships",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default="active", nullable=False),
        _created_at(),
        sa.CheckConstraint(
            "role IN ('owner', 'admin', 'cashier')", name=op.f("ck_memberships_role")
        ),
        sa.CheckConstraint("status IN ('active', 'disabled')", name=op.f("ck_memberships_status")),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_memberships_tenant_id_tenants")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_memberships_user_id_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_memberships")),
        sa.UniqueConstraint("tenant_id", "user_id", name=op.f("uq_memberships_tenant_id")),
    )
    op.create_index(op.f("ix_memberships_user_id"), "memberships", ["user_id"])

    op.create_table(
        "refresh_tokens",
        sa.Column("id", sa.Uuid(), server_default=UUID_PK, nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("tenant_id", sa.Uuid(), nullable=False),
        sa.Column("family_id", sa.Uuid(), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False),
        _created_at(),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("rotated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_agent", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_refresh_tokens_tenant_id_tenants")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_refresh_tokens_user_id_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_refresh_tokens")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_refresh_tokens_token_hash")),
    )
    op.create_index(op.f("ix_refresh_tokens_family_id"), "refresh_tokens", ["family_id"])
    op.create_index(op.f("ix_refresh_tokens_user_id"), "refresh_tokens", ["user_id"])

    op.create_table(
        "login_attempts",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),  # bigserial
        sa.Column("email", sa.Text(), nullable=False),
        sa.Column("ip", sa.Text(), nullable=False),
        sa.Column("succeeded", sa.Boolean(), nullable=False),
        _created_at(),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_login_attempts")),
    )
    op.create_index("ix_login_attempts_email_created_at", "login_attempts", ["email", "created_at"])

    op.create_table(
        "audit_log",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),  # bigserial
        sa.Column("tenant_id", sa.Uuid(), nullable=True),
        sa.Column("actor_user_id", sa.Uuid(), nullable=True),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("entity", sa.Text(), nullable=False),
        sa.Column("entity_id", sa.Text(), nullable=False),
        sa.Column(
            "data",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        _created_at(),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_audit_log_tenant_id_tenants")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_audit_log")),
    )
    op.create_index("ix_audit_log_tenant_id_created_at", "audit_log", ["tenant_id", "created_at"])

    # memberships: el comercio activo ve sus membresías y el usuario ve las propias (en
    # cualquier comercio, para elegir al iniciar sesión); solo se escribe en el comercio activo.
    op.execute("ALTER TABLE memberships ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE memberships FORCE ROW LEVEL SECURITY")
    in_tenant = f"tenant_id = {CURRENT_TENANT_ID}"
    op.execute(
        "CREATE POLICY membership_select ON memberships FOR SELECT "
        f"USING ({in_tenant} OR user_id = {CURRENT_USER_ID})"
    )
    op.execute(
        f"CREATE POLICY membership_insert ON memberships FOR INSERT WITH CHECK ({in_tenant})"
    )
    op.execute(
        "CREATE POLICY membership_update ON memberships FOR UPDATE "
        f"USING ({in_tenant}) WITH CHECK ({in_tenant})"
    )
    op.execute(f"CREATE POLICY membership_delete ON memberships FOR DELETE USING ({in_tenant})")

    # tenants: solo lectura para la app (el alta y la suspensión son del operador, vía sc_admin).
    op.execute("ALTER TABLE tenants ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE tenants FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_select ON tenants FOR SELECT "
        f"USING (id = {CURRENT_TENANT_ID} OR id IN "
        f"(SELECT m.tenant_id FROM memberships m WHERE m.user_id = {CURRENT_USER_ID}))"
    )
    op.execute("REVOKE INSERT, UPDATE, DELETE ON tenants FROM sc_app")

    # audit_log: aislada por comercio y de solo agregado para la app.
    enable_tenant_rls("audit_log")
    op.execute("REVOKE UPDATE, DELETE ON audit_log FROM sc_app")

    op.execute(
        "GRANT USAGE, SELECT ON SEQUENCE audit_log_id_seq, login_attempts_id_seq TO sc_admin"
    )


def downgrade() -> None:
    # La política de `tenants` depende de `memberships`: sin quitarla antes, DROP TABLE falla.
    op.execute("DROP POLICY tenant_select ON tenants")
    op.drop_table("audit_log")
    op.drop_table("login_attempts")
    op.drop_table("refresh_tokens")
    op.drop_table("memberships")
    op.drop_table("users")
    op.drop_table("tenants")

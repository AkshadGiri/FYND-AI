"""users, per-user ownership of documents and conversations, file bytes in the database

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-27
"""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=True),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("token_version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_users_email"), "users", ["email"], unique=True)

    with op.batch_alter_table("documents") as b:
        b.add_column(sa.Column("owner_id", sa.String(length=36), nullable=True))
        b.add_column(sa.Column("file_data", sa.LargeBinary(), nullable=True))
        b.create_foreign_key("fk_documents_owner", "users", ["owner_id"], ["id"], ondelete="CASCADE")
        b.drop_index("ix_documents_file_hash")
        b.create_index("ix_documents_file_hash", ["file_hash"], unique=False)
        b.create_index("ix_documents_owner_id", ["owner_id"], unique=False)
        b.create_unique_constraint("uq_document_owner_hash", ["owner_id", "file_hash"])

    with op.batch_alter_table("conversations") as b:
        b.add_column(sa.Column("owner_id", sa.String(length=36), nullable=True))
        b.create_foreign_key("fk_conversations_owner", "users", ["owner_id"], ["id"], ondelete="CASCADE")
        b.create_index("ix_conversations_owner_id", ["owner_id"], unique=False)


def downgrade() -> None:
    with op.batch_alter_table("conversations") as b:
        b.drop_index("ix_conversations_owner_id")
        b.drop_constraint("fk_conversations_owner", type_="foreignkey")
        b.drop_column("owner_id")
    with op.batch_alter_table("documents") as b:
        b.drop_constraint("uq_document_owner_hash", type_="unique")
        b.drop_index("ix_documents_owner_id")
        b.drop_index("ix_documents_file_hash")
        b.create_index("ix_documents_file_hash", ["file_hash"], unique=True)
        b.drop_constraint("fk_documents_owner", type_="foreignkey")
        b.drop_column("file_data")
        b.drop_column("owner_id")
    op.drop_index(op.f("ix_users_email"), table_name="users")
    op.drop_table("users")

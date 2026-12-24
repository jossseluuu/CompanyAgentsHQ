"""Arranque local sin Docker: PostgreSQL embebido, migraciones y API con cola en proceso."""

import os
import subprocess
import sys
from pathlib import Path

from localdb import database_url, start

BACKEND = Path(__file__).resolve().parents[1]
database = os.environ.get("DEV_DATABASE", "companyagentshq")
server = start(BACKEND / ".local" / "pgdata")
if database not in server.psql("select datname from pg_database;").split():
    server.psql(f"create database {database};")
env = {
    **os.environ,
    "DATABASE_URL": database_url(server, database),
    "QUEUE_BACKEND": "inline",
    "BUS_BACKEND": "memory",
    "STORAGE_BACKEND": "local",
}
subprocess.run([sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "head"], cwd=BACKEND, env=env, check=True)
subprocess.run(
    [sys.executable, "-m", "uvicorn", "app.main:app", "--port", os.environ.get("PORT", "8000")],
    cwd=BACKEND,
    env=env,
    check=False,
)

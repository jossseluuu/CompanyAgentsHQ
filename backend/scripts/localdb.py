"""PostgreSQL embebido, tolerante a la recuperación tras un apagado sucio."""

import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import pgserver
import psutil
from pgserver.postgres_server import PostgresServer

BACKEND = Path(__file__).resolve().parents[1]
RECOVERY_SECONDS = 90
RETRY_SECONDS = 5


def _kill_orphans() -> None:
    """Un auxiliar cuyo postmaster murió retiene el fichero de log en Windows y ningún arranque progresa."""
    for process in psutil.process_iter(["name", "cmdline", "ppid"]):
        info = process.info
        forked = any(arg.startswith("--fork") for arg in info["cmdline"] or [])  # solo hijos: nunca el postmaster
        if info["name"] == "postgres.exe" and forked and not psutil.pid_exists(info["ppid"]):
            process.kill()


def start(data: Path) -> Any:
    """En Windows la recuperación tarda más de 30 s por su propio fichero de log; pgserver se rinde a los 10."""
    data.parent.mkdir(exist_ok=True)
    deadline = time.monotonic() + RECOVERY_SECONDS
    while True:
        try:
            return pgserver.get_server(data, cleanup_mode=None)
        except (subprocess.TimeoutExpired, AssertionError):  # AssertionError: arrancado, pero aún no «ready»
            if time.monotonic() > deadline:
                raise
            _kill_orphans()
            PostgresServer._instances.clear()  # guarda la instancia fallida y el reintento la devolvería sin datos
            print("PostgreSQL se está recuperando de un apagado sucio; espero…", flush=True)
            time.sleep(RETRY_SECONDS)


def database_url(server: Any, database: str) -> str:
    """En Windows pgserver escucha en un puerto; en Linux y macOS, en un socket Unix y su dirección no lleva puerto."""
    return str(server.get_uri(database=database)).replace("postgresql://", "postgresql+asyncpg://", 1)


def migrate(database_url: str) -> None:
    env = {**os.environ, "DATABASE_URL": database_url}
    subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "head"], cwd=BACKEND, check=True, env=env
    )


def start_for_tests(backend: Path) -> Any:
    """Clúster aparte del de la empresa real. Sin fsync: si se corrompe, se borra y se vuelve a crear."""
    server = start(backend / ".local" / "pgtest")
    if "off" not in server.psql("show fsync;"):
        server.psql("alter system set fsync = off;")
        server.psql("alter system set full_page_writes = off;")
        server.psql("alter system set synchronous_commit = off;")
        server.psql("select pg_reload_conf();")
    return server

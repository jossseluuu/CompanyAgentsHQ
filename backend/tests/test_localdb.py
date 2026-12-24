import subprocess
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from pgserver.utils import PostmasterInfo
from sqlalchemy.engine import make_url

from scripts import localdb


@pytest.mark.parametrize("failure", [subprocess.TimeoutExpired("pg_ctl", 10), AssertionError()])
def test_start_retries_without_reusing_the_failed_instance(
    failure: Exception, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    instances: dict[Path, str] = {}
    ready = object()

    def get_server(data: Path, cleanup_mode: Any = None) -> Any:
        if data in instances:
            return instances[data]  # lo que hace pgserver: devuelve la instancia guardada, aunque falle
        if not get_server.failed:  # type: ignore[attr-defined]
            get_server.failed = True  # type: ignore[attr-defined]
            instances[data] = "rota"
            raise failure
        return ready

    get_server.failed = False  # type: ignore[attr-defined]
    monkeypatch.setattr(localdb.pgserver, "get_server", get_server)
    monkeypatch.setattr(localdb.PostgresServer, "_instances", instances)
    monkeypatch.setattr(localdb, "RETRY_SECONDS", 0)
    monkeypatch.setattr(localdb, "_kill_orphans", lambda: None)

    assert localdb.start(tmp_path / "pgdata") is ready


@pytest.mark.parametrize(
    ("where", "host", "port", "query"),
    [
        ({"hostname": "127.0.0.1", "port": 5433, "socket_dir": None}, "127.0.0.1", 5433, {}),
        ({"hostname": None, "port": 5432, "socket_dir": "/run/pg"}, None, None, {"host": "/run/pg"}),
    ],
)
def test_database_url_works_with_a_port_and_with_a_unix_socket(
    where: dict[str, Any], host: str | None, port: int | None, query: dict[str, str]
) -> None:
    class Server:
        def get_uri(self, database: str) -> str:
            return PostmasterInfo.get_uri(SimpleNamespace(**where), database=database)  # type: ignore[arg-type]

    url = make_url(localdb.database_url(Server(), "prueba"))

    assert (url.drivername, url.database) == ("postgresql+asyncpg", "prueba")
    assert (url.host or None, url.port, dict(url.query)) == (host, port, query)

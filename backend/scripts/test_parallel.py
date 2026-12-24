"""Pruebas en paralelo: los ficheros se reparten en procesos, cada uno con su propia base de datos."""

import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from localdb import migrate, start_for_tests

BACKEND = Path(__file__).resolve().parents[1]
WORKERS = int(os.environ.get("TEST_WORKERS", "5"))
TEMPLATE = "cahq_template"


def split(files: list[Path]) -> list[list[Path]]:
    """Reparte los ficheros en grupos de tamaño parecido: arrancar un proceso cuesta más que muchas pruebas."""
    groups: list[list[Path]] = [[] for _ in range(min(WORKERS, len(files)))]
    for path in sorted(files, key=lambda p: -p.stat().st_size):
        min(groups, key=lambda g: sum(p.stat().st_size for p in g)).append(path)
    return groups


def run(job: tuple[int, list[Path]]) -> tuple[int, str, float]:
    number, files = job
    started = time.monotonic()
    env = {**os.environ, "TEST_DATABASE": f"cahq_group{number}", "TEST_TEMPLATE": TEMPLATE}
    # 180 s: es para cazar cuelgues, y con cinco procesos una prueba lenta puede pasar de los 60 s de siempre
    command = [sys.executable, "-m", "pytest", "-q", "--timeout=180", "-p", "no:cacheprovider", "--durations=3"]
    command += [*map(str, files), *sys.argv[1:]]
    done = subprocess.run(command, cwd=BACKEND, env=env, capture_output=True, encoding="utf-8", errors="replace")
    return done.returncode, done.stdout + done.stderr, time.monotonic() - started


def main() -> int:
    server = start_for_tests(BACKEND)
    port = server.get_uri().rsplit(":", 1)[1].split("/")[0]
    server.psql(f"drop database if exists {TEMPLATE} with (force);")
    server.psql(f"create database {TEMPLATE};")
    migrate(f"postgresql+asyncpg://postgres:@127.0.0.1:{port}/{TEMPLATE}")
    groups = split(list((BACKEND / "tests").glob("test_*.py")))
    with ThreadPoolExecutor(len(groups)) as pool:
        results = list(pool.map(run, enumerate(groups)))
    for files, (code, output, seconds) in zip(groups, results, strict=True):
        if code:
            print(output)
        lines = output.strip().splitlines()
        names = ", ".join(p.stem for p in files)
        print(f"{'ok ' if code == 0 else 'MAL'} {seconds:5.0f} s  {lines[-1] if lines else 'sin salida'}  [{names}]")
    for number in range(len(groups)):
        server.psql(f"drop database if exists cahq_group{number} with (force);")
    server.psql(f"drop database if exists {TEMPLATE} with (force);")
    return int(any(code for code, _, _ in results))


if __name__ == "__main__":
    sys.exit(main())

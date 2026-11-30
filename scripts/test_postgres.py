#!/usr/bin/env python3
"""Run Django tests against a disposable PostgreSQL cluster, never the .env database."""

import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]


def main():
    pg_config = shutil.which("pg_config")
    if not pg_config:
        raise SystemExit("PostgreSQL development tools (pg_config) are required.")
    bindir = Path(subprocess.check_output([pg_config, "--bindir"], text=True).strip())
    sharedir = Path(subprocess.check_output([pg_config, "--sharedir"], text=True).strip())
    if not (sharedir / "extension/postgis.control").is_file():
        raise SystemExit("PostGIS for this PostgreSQL version is required; no SQLite fallback.")
    with tempfile.TemporaryDirectory(prefix="zitounet-tests-") as directory:
        base = Path(directory)
        data = base / "data"
        socket = base / "socket"
        socket.mkdir()
        subprocess.run(
            [str(bindir / "initdb"), "-D", str(data), "-U", "zitounet_test",
             "--auth-local=trust", "--auth-host=reject", "--no-locale", "--encoding=UTF8"],
            check=True, stdout=subprocess.DEVNULL,
        )
        started = False
        try:
            subprocess.run(
                [str(bindir / "pg_ctl"), "-D", str(data), "-l", str(base / "postgres.log"),
                 "-o", f"-F -c listen_addresses='' -k {socket}", "-w", "start"],
                check=True, stdout=subprocess.DEVNULL,
            )
            started = True
            environment = os.environ.copy()
            environment.update({
                "DB_NAME": "zitounet_isolated", "DB_USER": "zitounet_test",
                "DB_PASSWORD": "", "DB_HOST": str(socket), "DB_PORT": "5432",
                "DJANGO_SECRET_KEY": "isolated-tests-only",
            })
            arguments = sys.argv[1:] or ["test", "--noinput"]
            return subprocess.call(
                [sys.executable, str(ROOT / "backend/manage.py"), *arguments],
                cwd=ROOT / "backend", env=environment,
            )
        finally:
            if started:
                subprocess.run(
                    [str(bindir / "pg_ctl"), "-D", str(data), "-m", "immediate", "-w", "stop"],
                    check=True, stdout=subprocess.DEVNULL,
                )


if __name__ == "__main__":
    raise SystemExit(main())

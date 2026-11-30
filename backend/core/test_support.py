"""Serveur Vite éphémère pour les tests HTTP et navigateur sur LiveServerTestCase."""

from contextlib import contextmanager
import os
import shutil
import signal
import socket
import subprocess
import tempfile
import time
from urllib.error import URLError
from urllib.request import urlopen

from django.conf import settings


FRONTEND = settings.BASE_DIR.parent / "frontend"
VITE = FRONTEND / "node_modules/vite/bin/vite.js"
FRONTEND_AVAILABLE = bool(shutil.which("node") and VITE.is_file())


@contextmanager
def vite_server(django_url):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    with tempfile.TemporaryFile() as log:
        process = subprocess.Popen(
            [shutil.which("node"), str(VITE), "--host", "127.0.0.1", "--port", str(port), "--strictPort"],
            cwd=FRONTEND, env={**os.environ, "ZITOUNET_API_TARGET": django_url},
            stdout=log, stderr=log, start_new_session=True,
        )
        try:
            deadline = time.monotonic() + 20
            while True:
                try:
                    with urlopen(origin + "/api/auth/session/", timeout=2) as response:
                        if response.status == 200:
                            break
                except (URLError, TimeoutError, ConnectionError):
                    pass
                if process.poll() is not None or time.monotonic() >= deadline:
                    log.seek(0)
                    raise RuntimeError("Le proxy Vite n'a pas démarré : " + log.read(2000).decode(errors="replace"))
                time.sleep(.1)
            yield origin
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait(timeout=5)

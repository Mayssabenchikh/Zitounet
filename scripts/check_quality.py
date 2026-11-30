#!/usr/bin/env python3
"""Vérifications reproductibles sans utiliser la base de développement ni installer de dépendances."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", action="store_true", help="Inclure le parcours Chrome/Chromium réel sur la base temporaire.")
    args = parser.parse_args()
    if not shutil.which("npm") or not (ROOT / "frontend/node_modules/vite").is_dir():
        parser.error("Node/npm et les dépendances frontend sont requis (npm ci depuis frontend).")
    if args.browser and not any(shutil.which(name) for name in ("google-chrome", "chromium", "chromium-browser")):
        parser.error("--browser exige Chrome/Chromium installé ; aucune installation automatique.")
    environment = {**os.environ, "ZITOUNET_BROWSER_TESTS": "1" if args.browser else "0"}
    commands = [
        ([sys.executable, "scripts/compile_translations.py"], ROOT),
        (["npm", "test"], ROOT / "frontend"),
        (["npm", "run", "build"], ROOT / "frontend"),
        ([sys.executable, "scripts/test_postgres.py", "test", "--noinput", "-v", "1"], ROOT),
    ]
    for command, directory in commands:
        print("\n> " + " ".join(command), flush=True)
        result = subprocess.run(command, cwd=directory, env=environment)
        if result.returncode:
            return result.returncode
    print("\nQualité validée : traductions, React, TypeScript, build et PostgreSQL/PostGIS."
          + (" Parcours navigateur inclus." if args.browser else " Parcours navigateur non demandé."))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""Compile les catalogues singuliers de cette phase sans installation système.

Compatible GNU gettext (.mo). Pour ajouter des pluriels/contextes, utiliser
les outils GNU gettext et `python manage.py compilemessages`.
"""

import ast
from pathlib import Path
import struct


ROOT = Path(__file__).resolve().parents[1]


def read_catalog(path):
    messages = {}
    for block in path.read_text(encoding="utf-8").split("\n\n"):
        entry = {}
        field = None
        for line in block.splitlines():
            if line.startswith("#") or not line.strip():
                if "fuzzy" in line:
                    raise ValueError(f"Unreviewed translation in {path}")
                continue
            if line.startswith("msgid "):
                field = "id"
                entry[field] = ast.literal_eval(line[6:])
            elif line.startswith("msgstr "):
                field = "translation"
                entry[field] = ast.literal_eval(line[7:])
            elif line.startswith('"') and field:
                entry[field] += ast.literal_eval(line)
            else:
                raise ValueError(f"Unsupported PO syntax in {path}: {line}")
        if entry:
            key = entry["id"]
            if key in messages or not entry.get("translation"):
                raise ValueError(f"Duplicate or missing translation in {path}: {key}")
            messages[key] = entry["translation"]
    return messages


def compile_catalog(path):
    messages = read_catalog(path)
    pairs = sorted((key.encode("utf-8"), value.encode("utf-8")) for key, value in messages.items())
    count = len(pairs)
    keys = b""
    values = b""
    key_table = []
    value_table = []
    data_start = 28 + 16 * count
    for key, value in pairs:
        key_table.append((len(key), data_start + len(keys)))
        value_table.append((len(value), len(values)))
        keys += key + b"\0"
        values += value + b"\0"
    payload = struct.pack("<7I", 0x950412DE, 0, count, 28, 28 + 8 * count, 0, 0)
    payload += b"".join(struct.pack("<2I", *item) for item in key_table)
    payload += b"".join(struct.pack("<2I", size, data_start + len(keys) + offset)
                        for size, offset in value_table)
    path.with_suffix(".mo").write_bytes(payload + keys + values)


if __name__ == "__main__":
    for catalog in sorted((ROOT / "backend/locale").glob("*/LC_MESSAGES/django.po")):
        compile_catalog(catalog)
        print(catalog.relative_to(ROOT))

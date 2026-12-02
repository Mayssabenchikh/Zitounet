"""Enrichissement textuel optionnel via Gemini. Le classement reste PostGIS."""

from __future__ import annotations

import json
import logging
import urllib.error
import urllib.request
from typing import Any

from django.conf import settings
from django.utils.translation import get_language

logger = logging.getLogger(__name__)


def _language_name() -> str:
    code = (get_language() or "fr").split("-")[0].lower()
    return {"fr": "français", "ar": "arabe tunisien", "en": "anglais"}.get(code, "français")


def enrichir_recommandations(items: list[dict[str, Any]], *, quantite_kg, debut_prevu,
                             contexte: str = "saturation") -> dict[str, str]:
    """Ajoute `explication_ia` sur chaque item si Gemini répond. Soft-fail sinon."""
    key = (getattr(settings, "GEMINI_API_KEY", None) or "").strip()
    if not key or not items:
        return {}

    payload_items = []
    for item in items:
        mill = item.get("huilerie") or {}
        if hasattr(mill, "nom"):
            mill_data = {
                "id": mill.pk,
                "nom": mill.nom,
                "gouvernorat": mill.gouvernorat,
                "distance_km": round(getattr(mill, "distance", None).m / 1000, 2)
                if getattr(mill, "distance", None) is not None else None,
            }
        else:
            mill_data = {
                "id": mill.get("id"),
                "nom": mill.get("nom"),
                "gouvernorat": mill.get("gouvernorat"),
                "distance_km": mill.get("distance_km"),
            }
        payload_items.append({
            "rang": item.get("rang"),
            "huilerie": mill_data,
            "debut_prevu": str(item.get("debut_prevu")),
            "attente_minutes": item.get("attente_minutes"),
            "duree_minutes": item.get("duree_minutes"),
            "capacite_kg_h": item.get("capacite_kg_h"),
            "motif": item.get("motif"),
        })

    if contexte == "panne":
        intro = (
            "Tu aides un agriculteur tunisien après une panne sur l'huilerie prévue. "
            "Propose les alternatives les plus proches de sa destination initiale. "
        )
    else:
        intro = "Tu aides un agriculteur tunisien à choisir une huilerie de secours. "

    prompt = (
        f"{intro}"
        f"Réponds uniquement en {_language_name()}. "
        "Les propositions sont déjà classées (distance, attente, durée, capacité) : "
        "ne change pas l'ordre et n'invente aucune huilerie ni créneau. "
        "Pour chaque rang, écris une explication courte (1-2 phrases) claire et concrète. "
        "Ajoute aussi un résumé global d'une phrase.\n"
        f"Contexte: {contexte}. Quantité: {quantite_kg} kg. Début souhaité: {debut_prevu}.\n"
        f"Propositions JSON:\n{json.dumps(payload_items, ensure_ascii=False)}\n"
        "Réponds uniquement en JSON strict:\n"
        '{"resume":"...","explications":[{"rang":1,"texte":"..."}]}'
    )

    model = (getattr(settings, "GEMINI_MODEL", None) or "gemini-2.0-flash").strip()
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent?key={key}"
    )
    body = json.dumps({
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.3,
            "maxOutputTokens": 800,
            "responseMimeType": "application/json",
        },
    }).encode("utf-8")

    request = urllib.request.Request(
        url, data=body, method="POST",
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=8) as response:
            raw = json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, json.JSONDecodeError, OSError) as exc:
        logger.warning("Gemini indisponible pour les recommandations: %s", exc)
        return {}

    try:
        text = raw["candidates"][0]["content"]["parts"][0]["text"]
        data = json.loads(text)
    except (KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
        logger.warning("Réponse Gemini invalide: %s", exc)
        return {}

    by_rank = {
        int(entry["rang"]): str(entry["texte"]).strip()
        for entry in data.get("explications") or []
        if isinstance(entry, dict) and entry.get("rang") is not None and entry.get("texte")
    }
    for item in items:
        rank = item.get("rang")
        if rank in by_rank:
            item["explication_ia"] = by_rank[rank]

    resume = str(data.get("resume") or "").strip()
    return {"resume_ia": resume} if resume else {}

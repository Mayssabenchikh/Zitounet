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


def _call_gemini_json(prompt: str, *, max_output_tokens: int = 700) -> dict[str, Any] | None:
    key = (getattr(settings, "GEMINI_API_KEY", None) or "").strip()
    if not key:
        return None
    model = (getattr(settings, "GEMINI_MODEL", None) or "gemini-2.0-flash").strip()
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent?key={key}"
    )
    body = json.dumps({
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.35,
            "maxOutputTokens": max_output_tokens,
            "responseMimeType": "application/json",
        },
    }).encode("utf-8")
    request = urllib.request.Request(
        url, data=body, method="POST",
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            raw = json.loads(response.read().decode("utf-8"))
        text = raw["candidates"][0]["content"]["parts"][0]["text"]
        data = json.loads(text)
        return data if isinstance(data, dict) else None
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, json.JSONDecodeError,
            OSError, KeyError, IndexError, TypeError) as exc:
        logger.warning("Gemini indisponible pour le conseil qualité: %s", exc)
        return None


def conseil_qualite_huile(
    *,
    quantite_kg,
    litres,
    acidite_pct=None,
    type_olive_nom=None,
    litres_estimes=None,
    language: str | None = None,
) -> dict[str, str]:
    """Conseil agriculteur sur l’huile / qualité. Soft-fail vers un conseil local."""
    lang = (language or get_language() or "fr").split("-")[0].lower()
    if lang not in {"fr", "ar", "en"}:
        lang = "fr"

    try:
        qty = float(quantite_kg)
        oil = float(litres)
        yield_pct = round((oil / qty) * 100, 1) if qty > 0 else None
    except (TypeError, ValueError):
        qty = oil = None
        yield_pct = None
    try:
        acidity = None if acidite_pct in (None, "") else float(acidite_pct)
    except (TypeError, ValueError):
        acidity = None
    try:
        estimated = None if litres_estimes in (None, "") else float(litres_estimes)
    except (TypeError, ValueError):
        estimated = None

    fallback = _conseil_local(
        language=lang, acidity=acidity, yield_pct=yield_pct,
        oil=oil, estimated=estimated, variety=type_olive_nom,
    )

    lang_name = {"fr": "français", "ar": "arabe tunisien", "en": "anglais"}[lang]
    prompt = (
        f"Tu es un conseiller oléicole pour un agriculteur en Tunisie. "
        f"Réponds uniquement en {lang_name}. "
        "Donne des conseils concrets, bienveillants et actionnables sur la qualité de l’huile "
        "et son usage/conservation. Ne promets aucun certificat officiel. "
        "Si l’acidité est fournie, situe-la par rapport aux repères huile d’olive "
        "(extra vierge ≤ 0,8 %, vierge ≤ 2 %). "
        "Réponds uniquement en JSON strict:\n"
        '{"titre":"...","qualite":"...","conservation":"...","usage":"..."}\n'
        "Chaque champ fait 1 à 2 phrases maximum.\n"
        f"Données: quantité_kg={quantite_kg}, litres_reels={litres}, "
        f"litres_estimes={litres_estimes}, rendement_pct={yield_pct}, "
        f"acidite_pct={acidite_pct}, variete={type_olive_nom}."
    )
    data = _call_gemini_json(prompt)
    if not data:
        return fallback

    titre = str(data.get("titre") or "").strip()
    qualite = str(data.get("qualite") or "").strip()
    conservation = str(data.get("conservation") or "").strip()
    usage = str(data.get("usage") or "").strip()
    parts = [part for part in (titre, qualite, conservation, usage) if part]
    if not parts:
        return fallback
    return {
        "titre": titre or fallback["titre"],
        "qualite": qualite or fallback["qualite"],
        "conservation": conservation or fallback["conservation"],
        "usage": usage or fallback["usage"],
        "texte": "\n\n".join(parts),
    }


def _conseil_local(*, language: str, acidity, yield_pct, oil, estimated, variety) -> dict[str, str]:
    variety_note = f" ({variety})" if variety else ""
    if language == "ar":
        titre = f"توصية حول جودة الزيت{variety_note}"
        if acidity is None:
            qualite = "لم تُسجَّل الحموضة. اطلب قياسها عند الإمكان لتقييم أدق لجودة الزيت."
        elif acidity <= 0.8:
            qualite = (
                f"الحموضة {acidity:.2f}% تشير إلى زيت ممتاز الجودة (في نطاق بكر ممتاز). "
                "حافظ على هذه الجودة بالتخزين الجيد."
            )
        elif acidity <= 2.0:
            qualite = (
                f"الحموضة {acidity:.2f}% مناسبة لزيت بكر، لكنها أعلى من نطاق البكر الممتاز. "
                "يفضّل استهلاكه بسرعة أكبر وتجنب الحرارة والضوء."
            )
        else:
            qualite = (
                f"الحموضة {acidity:.2f}% مرتفعة: يُفضّل استخدام الزيت للطبخ بدل الاستهلاك نيئًا، "
                "وتجنّب تخزينه لفترة طويلة."
            )
        if yield_pct is not None:
            if yield_pct < 14:
                qualite += f" المردود {yield_pct}% منخفض نسبيًا لهذا الموسم."
            elif yield_pct > 22:
                qualite += f" المردود {yield_pct}% جيد لهذا العصر."
            else:
                qualite += f" المردود {yield_pct}% ضمن المعدّل المعتاد."
        conservation = (
            "خزّن الزيت في عبوات داكنة محكمة الإغلاق، بعيدًا عن الضوء والحرارة والروائح القوية، "
            "ويُفضّل استهلاكه خلال 12 إلى 18 شهرًا."
        )
        usage = (
            "للاستخدام النيء (سلطات وأطباق باردة) اختر الزيت الأقل حموضة؛ "
            "وللطبخ اليومي يمكن استعمال الباقي دون إهدار."
        )
    elif language == "en":
        titre = f"Oil quality advice{variety_note}"
        if acidity is None:
            qualite = "Acidity was not recorded. Ask for a measurement when possible for a clearer quality reading."
        elif acidity <= 0.8:
            qualite = (
                f"Acidity at {acidity:.2f}% points to excellent quality (extra-virgin range). "
                "Protect it with careful storage."
            )
        elif acidity <= 2.0:
            qualite = (
                f"Acidity at {acidity:.2f}% fits virgin olive oil, above the extra-virgin range. "
                "Use it sooner and keep it away from heat and light."
            )
        else:
            qualite = (
                f"Acidity at {acidity:.2f}% is high: prefer cooking use rather than raw tasting, "
                "and avoid long storage."
            )
        if yield_pct is not None:
            if yield_pct < 14:
                qualite += f" Yield at {yield_pct}% is rather low for this batch."
            elif yield_pct > 22:
                qualite += f" Yield at {yield_pct}% is strong for this milling."
            else:
                qualite += f" Yield at {yield_pct}% is within a usual range."
        conservation = (
            "Store the oil in dark, airtight containers, away from light, heat and strong odours; "
            "ideally use it within 12 to 18 months."
        )
        usage = (
            "Keep the milder, lower-acidity oil for raw use (salads, finishing); "
            "use the rest for everyday cooking so nothing is wasted."
        )
    else:
        titre = f"Conseil qualité de l’huile{variety_note}"
        if acidity is None:
            qualite = (
                "L’acidité n’a pas été renseignée. Demandez-la si possible pour mieux situer la qualité."
            )
        elif acidity <= 0.8:
            qualite = (
                f"Acidité à {acidity:.2f} % : très bon niveau (repère extra vierge). "
                "Préservez cette qualité par un stockage soigneux."
            )
        elif acidity <= 2.0:
            qualite = (
                f"Acidité à {acidity:.2f} % : niveau d’huile vierge, au-dessus du repère extra vierge. "
                "Consommez-la un peu plus vite et évitez chaleur et lumière."
            )
        else:
            qualite = (
                f"Acidité à {acidity:.2f} % : élevée — privilégiez la cuisson plutôt que le goût à cru, "
                "et évitez une longue conservation."
            )
        if yield_pct is not None:
            if yield_pct < 14:
                qualite += f" Rendement {yield_pct} % plutôt bas pour ce lot."
            elif yield_pct > 22:
                qualite += f" Rendement {yield_pct} % solide pour cette trituration."
            else:
                qualite += f" Rendement {yield_pct} % dans une fourchette habituelle."
        if estimated is not None and oil is not None and estimated > 0:
            delta = ((oil - estimated) / estimated) * 100
            if abs(delta) >= 8:
                sens = "au-dessus" if delta > 0 else "en-dessous"
                qualite += f" Volume réel {sens} de l’estimation ({delta:+.0f} %)."
        conservation = (
            "Conservez l’huile dans des contenants sombres et bien fermés, à l’abri de la lumière, "
            "de la chaleur et des odeurs fortes ; idéalement consommez-la sous 12 à 18 mois."
        )
        usage = (
            "Gardez l’huile la plus douce / la moins acide pour l’assaisonnement à cru ; "
            "utilisez le reste en cuisine quotidienne pour ne rien gaspiller."
        )

    texte = "\n\n".join([titre, qualite, conservation, usage])
    return {
        "titre": titre,
        "qualite": qualite,
        "conservation": conservation,
        "usage": usage,
        "texte": texte,
    }

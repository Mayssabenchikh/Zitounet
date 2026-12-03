"""Catalogue des variétés d’olive : seed national + ajouts agriculteur."""

from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils.text import slugify
from django.utils.translation import gettext as _

from accounts.permissions import active_user
from core.validation import error

from .models import TypeOlive

DEFAULT_RENDEMENT_PCT = Decimal("18.00")


def _unique_code(base: str) -> str:
    root = (slugify(base) or "olive")[:36]
    candidate = root
    index = 2
    while TypeOlive.objects.filter(code=candidate).exists():
        suffix = f"-{index}"
        candidate = f"{root[: 40 - len(suffix)]}{suffix}"
        index += 1
    return candidate


@transaction.atomic
def creer_type_olive(*, auteur, nom_fr, nom_ar="", nom_en="", rendement_huile_pct=None):
    """Un agriculteur peut enrichir le catalogue avec une variété manquante."""
    actor = active_user(auteur)
    if actor.role != "agriculteur":
        error("permission_denied", _("Seuls les agriculteurs peuvent ajouter un type d’olive."))

    name_fr = (nom_fr or "").strip()
    if not name_fr or len(name_fr) > 80:
        error("invalid_olive_type_name", _("Indiquez un nom de variété valide (80 caractères max)."))

    name_ar = (nom_ar or "").strip()
    name_en = (nom_en or "").strip()
    if len(name_ar) > 80 or len(name_en) > 80:
        error("invalid_olive_type_name", _("Indiquez un nom de variété valide (80 caractères max)."))

    if TypeOlive.objects.filter(nom_fr__iexact=name_fr, actif=True).exists():
        error("olive_type_exists", _("Cette variété existe déjà dans le catalogue."))

    rendement = DEFAULT_RENDEMENT_PCT if rendement_huile_pct is None else rendement_huile_pct
    try:
        rendement = Decimal(str(rendement))
    except Exception:
        error("invalid_yield", _("Le rendement huile doit être un pourcentage entre 0 et 100."))
    if not (Decimal("0") < rendement < Decimal("100")):
        error("invalid_yield", _("Le rendement huile doit être un pourcentage entre 0 et 100."))

    code = _unique_code(name_fr)
    ordre = (TypeOlive.objects.order_by("-ordre").values_list("ordre", flat=True).first() or 0) + 10
    try:
        return TypeOlive.objects.create(
            code=code,
            nom_fr=name_fr,
            nom_ar=name_ar,
            nom_en=name_en or name_fr,
            rendement_huile_pct=rendement.quantize(Decimal("0.01")),
            actif=True,
            ordre=ordre,
        )
    except IntegrityError:
        error("olive_type_exists", _("Cette variété existe déjà dans le catalogue."))

"""Ordre commun à toutes les écritures : huileries, lignes, réservations."""

from django.utils.translation import gettext as _

from core.validation import error, identifier
from .models import Huilerie, LigneTrituration


def lock_mill(mill_id):
    try:
        return Huilerie.objects.select_for_update().get(pk=identifier(mill_id))
    except Huilerie.DoesNotExist:
        error("mill_not_found", _("Huilerie introuvable."))


def lock_lines(ids):
    ids = set(ids)
    mill_ids = list(LigneTrituration.objects.filter(pk__in=ids).values_list("huilerie_id", flat=True))
    list(Huilerie.objects.select_for_update().filter(pk__in=mill_ids).order_by("pk"))
    lines = {
        line.pk: line for line in LigneTrituration.objects.select_related("huilerie")
        .select_for_update(of=("self",)).filter(pk__in=ids).order_by("pk")
    }
    if len(lines) != len(ids):
        error("line_not_found", _("Ligne de trituration introuvable."))
    if any(line.huilerie_id not in mill_ids for line in lines.values()):
        error("concurrent_update", _("Les données ont changé. Veuillez réessayer."))
    return lines

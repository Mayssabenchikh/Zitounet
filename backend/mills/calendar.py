"""Créneaux consultables : mêmes règles que la recommandation et la réservation."""

from datetime import datetime, timedelta
from math import ceil

from django.utils import timezone
from django.utils.translation import gettext as _

from bookings.services import chercher_prochain_creneau, valider_recherche_creneau
from core.validation import error


def rechercher_creneaux(*, huilerie, quantite_kg, debut_prevu, fin, limite=12):
    quantity, _latest = valider_recherche_creneau(quantite_kg, debut_prevu, 0)
    if not isinstance(fin, datetime) or timezone.is_naive(fin):
        error("timezone_required", _("La date doit inclure un fuseau horaire."))
    if not timedelta(0) < fin - debut_prevu <= timedelta(days=7):
        error("invalid_period", _("La recherche doit couvrir une période positive de sept jours maximum."))
    if type(limite) is not int or not 1 <= limite <= 20:
        error("invalid_limit", _("Le nombre de propositions doit être compris entre 1 et 20."))
    slots = []
    for line in huilerie.lignes.filter(active=True).order_by("pk"):
        cursor = debut_prevu
        for _index in range(limite):
            slot = chercher_prochain_creneau(
                ligne_id=line.pk, quantite_kg=quantity, debut_prevu=cursor,
                attente_max_minutes=min(10080, ceil((fin - cursor).total_seconds() / 60)),
            )
            if not slot or slot["fin_prevue"] > fin:
                break
            slots.append(slot)
            cursor = slot["fin_prevue"]
            if cursor >= fin:
                break
    slots.sort(key=lambda slot: (slot["debut_prevu"], slot["duree_minutes"], slot["ligne_id"]))
    return {"huilerie_id": huilerie.pk, "creneaux": slots[:limite], "verifie_le": timezone.now(),
            "debut": debut_prevu, "fin": fin}

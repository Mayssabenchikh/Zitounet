"""Historique qualifié, avec les seules informations disponibles à la décision."""

from collections import Counter
from dataclasses import dataclass
from datetime import datetime
import math
from zoneinfo import ZoneInfo

from django.utils import timezone

from bookings.models import OperationTrituration


@dataclass(frozen=True)
class Observation:
    identifiant: int
    decision: datetime
    fin: datetime
    features: dict
    minutes: float
    reference: int


def positive(value, *, zero=False):
    if isinstance(value, bool):
        raise ValueError("boolean")
    number = float(value)
    if not math.isfinite(number) or number < 0 or (number == 0 and not zero):
        raise ValueError("non-positive or non-finite")
    return number


def features_contexte(context):
    """Liste fermée : ni quantité réelle, ni durée réelle, ni identité personnelle."""
    from bookings.services import calculer_duree_trituration

    if type(context.get("schema")) is not int or context["schema"] != 1 or context.get("version") != "formule-v1" or context.get("methode") != "formule":
        raise ValueError("unsupported snapshot")
    quantity = positive(context["quantite_kg"])
    capacity = positive(context["capacite_kg_h"])
    buffer = positive(context["tampon_minutes"], zero=True)
    reference = calculer_duree_trituration(context["quantite_kg"], capacity, buffer)
    if context["minutes"] != reference:
        raise ValueError("inconsistent baseline")
    planned = datetime.fromisoformat(context["debut_prevu"])
    if timezone.is_naive(planned):
        raise ValueError("naive timestamp")
    month = planned.astimezone(ZoneInfo("Africa/Tunis")).month
    mill, line = context["huilerie_id"], context["ligne_id"]
    if any(type(value) is not int or value <= 0 for value in (mill, line)):
        raise ValueError("invalid identifier")
    return {"quantite_estimee_kg": quantity, "capacite_kg_h": capacity,
            "tampon_minutes": buffer, "reference_minutes": reference,
            "mois_sin": math.sin(2 * math.pi * month / 12),
            "mois_cos": math.cos(2 * math.pi * month / 12),
            "huilerie": str(mill), "ligne": str(line)}


def observation(operation, *, now):
    booking = operation.reservation
    if operation.origine_donnees == "fictive" or booking.origine_donnees == "fictive" or booking.ligne.huilerie.origine_donnees == "fictive":
        return None, "fictive"
    if operation.origine_donnees != "reelle" or not operation.qualifie_le or not operation.qualifie_par_id:
        return None, "non_verifiee"
    start, end = operation.debut_reel, operation.fin_reelle
    if booking.statut != "terminee" or not start or not end or not operation.quantite_reelle_kg:
        return None, "incomplete"
    if start >= end or end > now:
        return None, "dates_invalides"
    # Les incidents connus pendant le traitement ne décrivent pas une marche normale.
    if booking.notifications.filter(code="incident_en_cours").exists() or booking.ligne.indisponibilites.chevauchant(start, end).exists():
        return None, "incident"
    try:
        context = operation.contexte_estimation
        features = features_contexte(context)
        decision = datetime.fromisoformat(context["capture_le"])
        if timezone.is_naive(decision) or decision > start:
            raise ValueError("snapshot unavailable at decision")
        if (context["ligne_id"] != booking.ligne_id or context["huilerie_id"] != booking.ligne.huilerie_id
                or datetime.fromisoformat(context["debut_prevu"]) != booking.debut_prevu):
            raise ValueError("snapshot from a different booking context")
        positive(operation.quantite_reelle_kg)
        minutes = (end - start).total_seconds() / 60
        row = Observation(operation.pk, decision, end, features, minutes, context["minutes"])
    except (KeyError, ValueError, TypeError, AttributeError, OverflowError):
        return None, "contexte_invalide"
    return row, None


def collecter_historique():
    rows, excluded = [], Counter()
    now = timezone.now()
    operations = OperationTrituration.objects.select_related("reservation__ligne__huilerie").order_by("pk")
    for operation in operations.iterator(chunk_size=200):
        row, reason = observation(operation, now=now)
        if row:
            rows.append(row)
        else:
            excluded[reason] += 1
    return rows, dict(sorted(excluded.items()))

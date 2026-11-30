"""Indicateurs calculés sur les enregistrements autorisés, sans séries simulées."""

from datetime import timedelta
from decimal import Decimal

from django.db.models import Count, Sum
from django.utils import timezone

from accounts.permissions import active_user
from mills.access import operational_mills
from mills.models import Indisponibilite, LigneTrituration, PlageOuverture
from .access import visible_bookings
from .models import OperationTrituration


def fusionner(intervals):
    result = []
    for start, end in sorted((a, b) for a, b in intervals if a < b):
        if result and start <= result[-1][1]:
            result[-1] = (result[-1][0], max(end, result[-1][1]))
        else:
            result.append((start, end))
    return result


def soustraire(openings, obstacles):
    result = []
    obstacles = fusionner(obstacles)
    for start, end in fusionner(openings):
        cursor = start
        for begin, finish in obstacles:
            if finish <= cursor:
                continue
            if begin >= end:
                break
            if begin > cursor:
                result.append((cursor, min(begin, end)))
            cursor = max(cursor, finish)
            if cursor >= end:
                break
        if cursor < end:
            result.append((cursor, end))
    return result


def minutes(intervals):
    return sum((end - start).total_seconds() / 60 for start, end in fusionner(intervals))


def sans_fictives(bookings):
    return bookings.exclude(origine_donnees="fictive").exclude(ligne__huilerie__origine_donnees="fictive")


def operations_terminees(bookings, *, inclure_fictives=False, now=None):
    operations = OperationTrituration.objects.filter(reservation__in=bookings, reservation__statut="terminee",
                                                    quantite_reelle_kg__gt=0, fin_reelle__isnull=False,
                                                    fin_reelle__lte=now or timezone.now())
    return operations if inclure_fictives else operations.exclude(origine_donnees="fictive")


def compteurs(*, utilisateur, bookings):
    actor = active_user(utilisateur)
    bookings = bookings.filter(pk__in=visible_bookings(actor))
    source_count = bookings.count()
    bookings = sans_fictives(bookings)
    completed = operations_terminees(bookings)
    return {"reservations": bookings.count(),
            "par_statut": dict(bookings.order_by().values_list("statut").annotate(total=Count("pk"))),
            "huileries_actives_accessibles": operational_mills(actor).filter(statut="active").exclude(origine_donnees="fictive").count(),
            "operations_terminees": completed.count(),
            "quantite_traitee_kg": completed.aggregate(total=Sum("quantite_reelle_kg"))["total"] or Decimal(0),
            "provenance": {"reservations_non_verifiees": bookings.filter(origine_donnees="non_verifiee").count(),
                           "operations_non_verifiees": completed.filter(origine_donnees="non_verifiee").count(),
                           "reservations_fictives_exclues": source_count - bookings.count()}}


def periode_par_defaut():
    start = timezone.localtime().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return start, (start + timedelta(days=32)).replace(day=1)


def indicateurs(*, utilisateur, debut, fin, huilerie_id=None, inclure_fictives=False):
    actor = active_user(utilisateur)
    now = timezone.now()
    bookings = visible_bookings(actor)
    mills = operational_mills(actor)
    if huilerie_id is not None:
        bookings = bookings.filter(ligne__huilerie_id=huilerie_id)
        mills = mills.filter(pk=huilerie_id)
    all_bookings = bookings
    if not inclure_fictives:
        bookings = sans_fictives(bookings)
        mills = mills.exclude(origine_donnees="fictive")
    planned = bookings.filter(debut_prevu__lt=fin, fin_prevue__gt=debut)
    completed = operations_terminees(bookings, inclure_fictives=inclure_fictives, now=now).filter(fin_reelle__gte=debut, fin_reelle__lt=fin)
    actual_total = planned_total = quantity = Decimal(0)
    count = 0
    for operation in completed.select_related("reservation"):
        actual_total += Decimal(str((operation.fin_reelle - operation.debut_reel).total_seconds())) / 60
        booking = operation.reservation
        planned_total += Decimal(str((booking.fin_prevue - booking.debut_prevu).total_seconds())) / 60
        quantity += operation.quantite_reelle_kg or 0
        count += 1

    active_lines = LigneTrituration.objects.filter(huilerie__in=mills, huilerie__statut="active", active=True).select_related("huilerie")
    available_total = reserved_total = downtime_total = 0
    incidents = Indisponibilite.objects.filter(ligne__huilerie__in=mills, annulee=False, debut__lt=fin, fin__gt=debut)
    # Intervalles réels connus, tronqués à une résolution antérieure à la fin prévue.
    incidents = [item for item in incidents if item.fin_effective > debut]
    breakdowns = [item for item in incidents if item.nature == "panne"]
    for line in active_lines:
        periods = list(PlageOuverture.objects.filter(huilerie_id=line.huilerie_id, active=True, debut__lt=fin, fin__gt=debut))
        opened = [(max(debut, p.debut), min(fin, p.fin)) for p in periods if p.statut == "ouverte"]
        closed = [(max(debut, p.debut), min(fin, p.fin)) for p in periods if p.statut == "fermee"]
        failures = [(max(debut, p.debut), min(fin, p.fin_effective)) for p in incidents if p.ligne_id == line.pk]
        available = soustraire(opened, [*closed, *failures])
        available_total += minutes(available)
        # La formule du moteur pour les échéances anciennes est partagée, sans écriture.
        from .services import _deadline
        held = [(max(debut, row.debut_prevu), min(fin, row.fin_prevue)) for row in planned.filter(
            ligne=line, statut__in=["en_attente", "confirmee", "en_cours", "terminee"])
            if row.statut != "en_attente" or _deadline(row) > now]
        reserved_total += minutes([(max(a, c), min(b, d)) for a, b in fusionner(held) for c, d in available])
    for line_id in {item.ligne_id for item in breakdowns}:
        downtime_total += minutes([(max(debut, item.debut), min(fin, item.fin_effective))
                                   for item in breakdowns if item.ligne_id == line_id])
    return {"periode": {"debut": debut, "fin": fin, "fuseau": "Africa/Tunis"},
            "inclure_fictives": inclure_fictives,
            "reservations": planned.count(),
            "par_statut": dict(planned.order_by().values_list("statut").annotate(total=Count("pk"))),
            "huileries_actives_accessibles": mills.filter(statut="active").count(),
            "operations_terminees": count, "quantite_traitee_kg": quantity,
            "durees": {"operations_comparees": count,
                       "prevues_total_minutes": float(planned_total), "reelles_total_minutes": float(actual_total),
                       "prevues_moyenne_minutes": float(planned_total / count) if count else None,
                       "reelles_moyenne_minutes": float(actual_total / count) if count else None},
            "occupation": {"accessible": mills.exists(), "minutes_disponibles": available_total,
                           "minutes_reservees": reserved_total,
                           "taux_pct": round(reserved_total / available_total * 100, 2) if available_total else None},
            "pannes": {"accessible": mills.exists(), "nombre": len(breakdowns),
                       "minutes_indisponibles": downtime_total,
                       "en_cours": sum(item.debut <= now < item.fin_effective for item in breakdowns)},
            "provenance": {"reservations_non_verifiees": planned.filter(origine_donnees="non_verifiee").count(),
                           "operations_non_verifiees": completed.filter(origine_donnees="non_verifiee").count(),
                           "reservations_fictives_exclues": all_bookings.filter(debut_prevu__lt=fin, fin_prevue__gt=debut).count() - planned.count()}}

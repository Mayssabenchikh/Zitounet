"""Règles métier des réservations, indépendantes des vues HTTP.

Ordre des verrous : huileries (id), lignes (id), réservations (id).
Les futurs services de gestion des pannes doivent respecter le même ordre.
"""

from contextlib import contextmanager
from datetime import datetime, timedelta
from decimal import Decimal, DecimalException, InvalidOperation, ROUND_CEILING, localcontext

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.translation import gettext as _

from accounts.permissions import (
    active_user as _actor, can_manage_mill as _manager, can_operate_mill as _operator,
)
from core.validation import error as _error, identifier as _identifier
from mills.locking import lock_lines as _locked_lines
from mills.models import Huilerie, Indisponibilite, PlageOuverture
from .models import HistoriqueReservation, OperationTrituration, Reservation
from .notifications import notifier_creation, notifier_replanification, notifier_transition
from predictions.estimation import contexte_estimation, estimer_duree


BLOQUANTS = ("en_attente", "confirmee", "en_retard", "en_cours", "terminee")


def _quantity(value):
    try:
        quantity = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        _error("invalid_quantity", _("Quantité invalide."))
    if not quantity.is_finite() or quantity <= 0:
        _error("invalid_quantity", _("La quantité doit être positive et finie."))
    if quantity > Decimal("99999999.99"):
        _error("quantity_too_large", _("Quantité trop élevée."))
    if quantity != quantity.quantize(Decimal("0.01")):
        _error("quantity_precision", _("Deux décimales maximum sont autorisées."))
    return quantity.quantize(Decimal("0.01"))


def _future_date(value):
    if not isinstance(value, datetime):
        _error("invalid_datetime", _("Date invalide."))
    if timezone.is_naive(value):
        _error("timezone_required", _("La date doit inclure un fuseau horaire."))
    if value <= timezone.now():
        _error("past_slot", _("Le créneau doit être dans le futur."))


def _reason(value, required=False):
    if not isinstance(value, str):
        _error("invalid_reason", _("Le motif doit être un texte."))
    if required and not value.strip():
        _error("reason_required", _("Un motif est obligatoire pour cette décision."))
    return value.strip()


def calculer_duree_trituration(quantite_kg, capacite_kg_h, tampon_minutes=15):
    """Quantité / capacité × 60 + tampon, arrondi au quart d'heure supérieur."""
    try:
        values = [Decimal(str(value)) for value in (quantite_kg, capacite_kg_h, tampon_minutes)]
        quantity, capacity, buffer = values
        if not all(value.is_finite() for value in values):
            raise ValueError
        if quantity <= 0 or capacity <= 0 or buffer < 0:
            raise ValueError
        with localcontext() as context:
            context.prec = 40
            minutes = quantity / capacity * 60 + buffer
            return int((minutes / 15).to_integral_value(rounding=ROUND_CEILING) * 15)
    except (DecimalException, ValueError, TypeError, OverflowError) as error:
        raise ValueError(_("Paramètres de durée invalides.")) from error


def _hold_duration():
    minutes = settings.BOOKING_HOLD_MINUTES
    if not isinstance(minutes, int) or isinstance(minutes, bool) or not 1 <= minutes <= 10080:
        raise ImproperlyConfigured("BOOKING_HOLD_MINUTES must be between 1 and 10080.")
    return timedelta(minutes=minutes)


def _deadline(booking):
    # Les demandes historiques sans expire_le ne doivent pas bloquer indéfiniment.
    return min(booking.expire_le or booking.created_at + _hold_duration(), booking.debut_prevu)


def _is_due(booking, now):
    return booking.statut == Reservation.Statut.EN_ATTENTE and _deadline(booking) <= now


def _history(booking, actor, *, old_status="", old_start=None, old_end=None, old_line=None, reason=""):
    return HistoriqueReservation.objects.create(
        reservation=booking, auteur=actor, ancien_statut=old_status,
        nouveau_statut=booking.statut, ancien_debut_prevu=old_start,
        ancien_fin_prevue=old_end, nouveau_debut_prevu=booking.debut_prevu,
        nouveau_fin_prevue=booking.fin_prevue, ancienne_ligne_id=old_line,
        nouvelle_ligne_id=booking.ligne_id, motif=reason,
    )


def _change(booking, status, actor, reason="", *, indisponibilite=None, notify=True, **fields):
    before = dict(old_status=booking.statut, old_start=booking.debut_prevu,
                  old_end=booking.fin_prevue, old_line=booking.ligne_id)
    booking.statut = status
    booking.motif_decision = reason
    for name, value in fields.items():
        setattr(booking, name, value)
    booking.save()
    history = _history(booking, actor, reason=reason, **before)
    if not notify:
        return booking
    if status == Reservation.Statut.A_REPLANIFIER:
        notifier_replanification(booking, reason, indisponibilite, cle_evenement=f"historique:{history.pk}")
    else:
        notifier_transition(booking, before["old_status"], history)
    return booking


def _expire(booking, now):
    if not _is_due(booking, now):
        return False
    _change(booking, Reservation.Statut.EXPIREE, None, _("Délai de confirmation dépassé."))
    return True


def _expire_line(line_id, now, exclude=None):
    bookings = Reservation.objects.select_for_update().filter(
        ligne_id=line_id, statut=Reservation.Statut.EN_ATTENTE,
    ).exclude(pk=exclude).order_by("pk")
    for booking in bookings:
        _expire(booking, now)


def _reservable_line(line, exclude=None):
    if not line.active:
        _error("inactive_line", _("Cette ligne est inactive."))
    if line.huilerie.statut != Huilerie.Statut.ACTIVE:
        _error("inactive_mill", _("Cette huilerie n'est pas active."))
    if Reservation.objects.filter(
        ligne=line, statut="en_cours", fin_prevue__lte=timezone.now(),
    ).exclude(pk=exclude).exists():
        _error("operation_overrun", _("Une opération dépasse son horaire prévu ; sa fin réelle doit être enregistrée."))


def _availability(line, quantity, start, exclude=None):
    _future_date(start)
    _reservable_line(line, exclude)
    try:
        end = start + timedelta(minutes=estimer_duree(
            quantite_kg=quantity, capacite_kg_h=line.capacite_kg_h, tampon_minutes=line.tampon_minutes,
        )["minutes"])
    except (ValueError, OverflowError):
        _error("invalid_duration", _("La durée calculée dépasse les limites autorisées."))
    openings = PlageOuverture.objects.filter(huilerie_id=line.huilerie_id, active=True)
    if not openings.filter(statut="ouverte", debut__lte=start, fin__gte=end).exists():
        _error("outside_opening", _("Aucune plage d'ouverture ne couvre entièrement ce créneau."))
    if openings.filter(statut="fermee", debut__lt=end, fin__gt=start).exists():
        _error("mill_closed", _("L'huilerie est fermée sur ce créneau."))
    if Indisponibilite.objects.chevauchant(start, end).filter(ligne=line).exists():
        _error("line_unavailable", _("La ligne est indisponible pendant cette période."))
    _expire_line(line.pk, timezone.now(), exclude=exclude)
    if Reservation.objects.filter(
        ligne=line, statut__in=BLOQUANTS, debut_prevu__lt=end, fin_prevue__gt=start,
    ).exclude(pk=exclude).exists():
        _error("slot_conflict", _("Ce créneau est déjà réservé."))
    return end


@contextmanager
def _integrity_guard():
    try:
        yield
    except IntegrityError as error:
        # Les autres erreurs restent visibles : une panne SQL n'est pas un conflit.
        if getattr(getattr(error.__cause__, "diag", None), "constraint_name", None) == "booking_line_no_overlap":
            raise ValidationError(_("Ce créneau est déjà réservé."), code="slot_conflict") from error
        raise


def creer_reservation(*, agriculteur, ligne_id, quantite_kg, debut_prevu, origine_donnees="non_verifiee",
                      type_olive_id=None):
    from mills.harvest import snapshot_estimation
    from mills.models import TypeOlive

    actor = _actor(agriculteur)
    if actor.role != "agriculteur":
        _error("farmer_required", _("Seul un agriculteur peut réserver."))
    quantity = _quantity(quantite_kg)
    if origine_donnees not in Reservation.Origine.values:
        _error("invalid_origin", _("Origine des données invalide."))
    ligne_id = _identifier(ligne_id)
    _future_date(debut_prevu)
    variety = None
    if type_olive_id is not None:
        variety = TypeOlive.objects.filter(pk=_identifier(type_olive_id), actif=True).first()
        if variety is None:
            _error("olive_type_required", _("Type d’olive invalide ou inactif."))
    with _integrity_guard(), transaction.atomic():
        line = _locked_lines([ligne_id])[ligne_id]
        if line.huilerie.origine_donnees == "fictive":
            origine_donnees = "fictive"
        end = _availability(line, quantity, debut_prevu)
        harvest = snapshot_estimation(mill=line.huilerie, type_olive=variety, quantite_kg=quantity) if variety else {}
        booking = Reservation.objects.create(
            agriculteur=actor, ligne=line, quantite_estimee_kg=quantity,
            debut_prevu=debut_prevu, fin_prevue=end,
            expire_le=min(timezone.now() + _hold_duration(), debut_prevu),
            origine_donnees=origine_donnees, estimation_duree=contexte_estimation(line, quantity, debut_prevu, end),
            **({
                "type_olive": harvest["type_olive"],
                "rendement_huile_pct_applique": harvest["rendement_huile_pct_applique"],
                "litres_estimes": harvest["litres_estimes"],
                "tarif_tnd_kg_applique": harvest["tarif_tnd_kg_applique"],
                "paiement_estime_tnd": harvest["paiement_estime_tnd"],
            } if harvest else {}),
        )
        _history(booking, actor, reason=_("Création de la réservation"))
        notifier_creation(booking)
        return booking


def verifier_disponibilite_ligne(*, ligne_id, quantite_kg, debut_prevu):
    """Vérification ponctuelle ; seule la création garantit ensuite la réservation."""
    line_id = _identifier(ligne_id)
    quantity = _quantity(quantite_kg)
    _future_date(debut_prevu)
    with transaction.atomic():
        line = _locked_lines([line_id])[line_id]
        try:
            end = _availability(line, quantity, debut_prevu)
        except ValidationError as error:
            return {"disponible": False, "code": error.code, "message": error.messages[0],
                    "debut_prevu": debut_prevu, "fin_prevue": None}
        return {"disponible": True, "code": "available", "message": "",
                "debut_prevu": debut_prevu, "fin_prevue": end}


def valider_recherche_creneau(quantite_kg, debut_prevu, attente_max_minutes):
    quantity = _quantity(quantite_kg)
    _future_date(debut_prevu)
    if (isinstance(attente_max_minutes, bool) or not isinstance(attente_max_minutes, int)
            or not 0 <= attente_max_minutes <= 10080):
        _error("invalid_wait", _("L'attente maximale doit être comprise entre 0 et 10080 minutes."))
    try:
        latest = debut_prevu + timedelta(minutes=attente_max_minutes)
    except OverflowError:
        _error("invalid_duration", _("La durée calculée dépasse les limites autorisées."))
    return quantity, latest


def chercher_prochain_creneau(*, ligne_id, quantite_kg, debut_prevu, attente_max_minutes=180):
    """Premier début compatible dans l'horizon, sans créer de réservation.

    Les intervalles [début, fin[ permettent deux rendez-vous contigus. Les sauts
    vers les fins des obstacles évitent une exploration minute par minute.
    """
    line_id = _identifier(ligne_id)
    quantity, latest = valider_recherche_creneau(quantite_kg, debut_prevu, attente_max_minutes)
    with transaction.atomic():
        line = _locked_lines([line_id])[line_id]
        try:
            _reservable_line(line)
        except ValidationError:
            return None
        minutes = estimer_duree(quantite_kg=quantity, capacite_kg_h=line.capacite_kg_h,
                                tampon_minutes=line.tampon_minutes)["minutes"]
        try:
            duration = timedelta(minutes=minutes)
            horizon_end = latest + duration
        except OverflowError:
            # Cette ligne ne peut contenir la quantité dans une plage représentable.
            return None
        _expire_line(line.pk, timezone.now())
        windows = PlageOuverture.objects.filter(
            huilerie_id=line.huilerie_id, active=True, debut__lt=horizon_end, fin__gt=debut_prevu,
        )
        blockers = list(windows.filter(statut="fermee").values_list("debut", "fin"))
        blockers.extend(
            (incident.debut, incident.fin_effective)
            for incident in Indisponibilite.objects.chevauchant(debut_prevu, horizon_end).filter(ligne=line)
        )
        blockers.extend(Reservation.objects.filter(
            ligne=line, statut__in=BLOQUANTS, debut_prevu__lt=horizon_end, fin_prevue__gt=debut_prevu,
        ).values_list("debut_prevu", "fin_prevue"))
        blockers.sort()
        for opening in windows.filter(statut="ouverte").order_by("debut", "pk"):
            candidate = max(debut_prevu, opening.debut)
            for begin, end in blockers:
                if candidate > latest or candidate + duration > opening.fin:
                    break
                if begin >= candidate + duration:
                    break
                if end > candidate:
                    candidate = end
            if candidate <= latest and candidate + duration <= opening.fin:
                # Revalidation avec les mêmes règles que la création, sous les mêmes verrous.
                end = _availability(line, quantity, candidate)
                return {"ligne_id": line.pk, "nom_ligne": line.nom,
                        "capacite_kg_h": line.capacite_kg_h, "tampon_minutes": line.tampon_minutes,
                        "debut_prevu": candidate, "fin_prevue": end, "duree_minutes": minutes,
                        "methode_duree": "formule", "version_duree": "formule-v1"}
        return None


@contextmanager
def _locked_booking(booking_id, target_line_id=None):
    try:
        snapshot = Reservation.objects.only("ligne_id").get(pk=booking_id)
    except Reservation.DoesNotExist:
        _error("booking_not_found", _("Réservation introuvable."))
    ids = [snapshot.ligne_id]
    if target_line_id is not None:
        ids.append(target_line_id)
    lines = _locked_lines(ids)
    booking = Reservation.objects.select_for_update().get(pk=booking_id)
    if booking.ligne_id != snapshot.ligne_id:
        _error("concurrent_update", _("Les données ont changé. Veuillez réessayer."))
    yield booking, lines


TRANSITIONS = {
    "confirm": ({"en_attente"}, "confirmee"),
    # Conservé pour l’historique / API legacy ; l’UI n’expose plus que « Annuler ».
    "refuse": ({"en_attente"}, "refusee"),
    "cancel": ({"en_attente", "confirmee", "a_replanifier", "en_retard"}, "annulee"),
    "reschedule": ({"en_attente", "confirmee", "a_replanifier", "en_retard"}, "en_attente"),
    "needs_reschedule": ({"en_attente", "confirmee", "en_retard"}, "a_replanifier"),
    "mark_late": ({"confirmee"}, "en_retard"),
    "mark_absent": ({"confirmee", "en_retard"}, "absent"),
    "start": ({"confirmee", "en_retard"}, "en_cours"),
    "finish": ({"en_cours"}, "terminee"),
}


def _transition(*, reservation_id, auteur, action, motif="", debut_prevu=None,
                ligne_id=None, quantite_reelle_kg=None, observation=""):
    actor = _actor(auteur)
    reservation_id = _identifier(reservation_id)
    if ligne_id is not None:
        ligne_id = _identifier(ligne_id)
    reason = _reason(motif, required=action in {"refuse", "needs_reschedule"})
    freed_slot = None
    with _integrity_guard(), transaction.atomic():
        with _locked_booking(reservation_id, ligne_id) as (booking, lines):
            source = lines[booking.ligne_id]
            own = booking.agriculteur_id == actor.pk
            manager = _manager(actor, source.huilerie)
            permitted = manager
            if action in {"cancel", "reschedule"}:
                permitted = manager or own
            elif action in {"start", "finish", "mark_late", "mark_absent"}:
                permitted = _operator(actor, source.huilerie)
            if not permitted:
                _error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
            expired = _expire(booking, timezone.now())
            if not expired:
                allowed, target_status = TRANSITIONS[action]
                if booking.statut not in allowed:
                    _error("invalid_transition", _("Cette transition de réservation n'est pas autorisée."))
                fields = {}
                if action == "confirm":
                    fields["fin_prevue"] = _availability(
                        source, booking.quantite_estimee_kg, booking.debut_prevu, exclude=booking.pk,
                    )
                    fields["expire_le"] = None
                    fields["estimation_duree"] = contexte_estimation(
                        source, booking.quantite_estimee_kg, booking.debut_prevu, fields["fin_prevue"],
                    )
                elif action == "reschedule":
                    target = lines[ligne_id if ligne_id is not None else booking.ligne_id]
                    if not own and not _manager(actor, target.huilerie):
                        _error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
                    end = _availability(target, booking.quantite_estimee_kg, debut_prevu, exclude=booking.pk)
                    fields.update(ligne=target, debut_prevu=debut_prevu, fin_prevue=end,
                                  expire_le=min(timezone.now() + _hold_duration(), debut_prevu),
                                  estimation_duree=contexte_estimation(target, booking.quantite_estimee_kg, debut_prevu, end))
                    if target.huilerie.origine_donnees == "fictive":
                        fields["origine_donnees"] = "fictive"
                elif action == "start":
                    now = timezone.now()
                    if now < booking.debut_prevu:
                        _error("operation_too_early", _("La trituration ne peut pas commencer avant le créneau prévu."))
                    if not source.active or source.huilerie.statut != "active":
                        _error("inactive_line", _("Cette ligne est inactive."))
                    if not PlageOuverture.objects.filter(
                        huilerie=source.huilerie, active=True, statut="ouverte", debut__lte=now, fin__gt=now,
                    ).exists():
                        _error("mill_closed", _("L'huilerie est fermée sur ce créneau."))
                    if Indisponibilite.objects.a_linstant(now).filter(ligne=source).exists():
                        _error("line_unavailable", _("La ligne est indisponible pendant cette période."))
                    if PlageOuverture.objects.filter(huilerie=source.huilerie, active=True, statut="fermee", debut__lte=now, fin__gt=now).exists():
                        _error("mill_closed", _("L'huilerie est fermée sur ce créneau."))
                    if Reservation.objects.filter(ligne=source, statut="en_cours").exclude(pk=booking.pk).exists():
                        _error("operation_in_progress", _("Une trituration est déjà en cours sur cette ligne."))
                    OperationTrituration.objects.create(
                        reservation=booking, agent=actor, debut_reel=now,
                        contexte_estimation=dict(booking.estimation_duree),
                        origine_donnees="fictive" if booking.origine_donnees == "fictive" else "non_verifiee",
                    )
                elif action == "finish":
                    quantity = _quantity(quantite_reelle_kg)
                    note = _reason(observation)
                    try:
                        operation = OperationTrituration.objects.select_for_update().get(reservation=booking)
                    except OperationTrituration.DoesNotExist:
                        _error("operation_missing", _("Aucune opération en cours n'est enregistrée."))
                    now = timezone.now()
                    if operation.debut_reel is None or operation.fin_reelle is not None or now <= operation.debut_reel:
                        _error("invalid_operation", _("Les horaires réels de l'opération sont incohérents."))
                    operation.fin_reelle = now
                    operation.quantite_reelle_kg = quantity
                    operation.observation = note
                    operation.save()
                if action not in {"confirm", "reschedule"}:
                    fields["expire_le"] = None
                if action in {"cancel", "refuse", "mark_absent"}:
                    freed_slot = (booking.debut_prevu, booking.fin_prevue, booking.ligne_id)
                _change(booking, target_status, actor, reason, **fields)
    # L'expiration est validée avant de signaler l'échec de l'action demandée.
    if expired:
        _error("booking_expired", _("Cette demande de réservation a expiré."))
    if freed_slot is not None:
        from .waitlist import liberer_et_promouvoir
        start, end, _line_id = freed_slot
        liberer_et_promouvoir(booking, slot_start=start, slot_end=end)
    return booking


def confirmer_reservation(*, reservation_id, auteur):
    return _transition(reservation_id=reservation_id, auteur=auteur, action="confirm")


def refuser_reservation(*, reservation_id, auteur, motif):
    return _transition(reservation_id=reservation_id, auteur=auteur, action="refuse", motif=motif)


def annuler_reservation(*, reservation_id, auteur, motif=""):
    return _transition(reservation_id=reservation_id, auteur=auteur, action="cancel", motif=motif)


def signaler_replanification(*, reservation_id, auteur, motif):
    return _transition(reservation_id=reservation_id, auteur=auteur, action="needs_reschedule", motif=motif)


def replanifier_reservation(*, reservation_id, auteur, debut_prevu, ligne_id=None, motif=""):
    return _transition(reservation_id=reservation_id, auteur=auteur, action="reschedule",
                       debut_prevu=debut_prevu, ligne_id=ligne_id, motif=motif)


def signaler_retard(*, reservation_id, auteur, motif=""):
    return _transition(reservation_id=reservation_id, auteur=auteur, action="mark_late", motif=motif)


def signaler_absence(*, reservation_id, auteur, motif=""):
    return _transition(reservation_id=reservation_id, auteur=auteur, action="mark_absent", motif=motif)


def demarrer_trituration(*, reservation_id, auteur):
    return _transition(reservation_id=reservation_id, auteur=auteur, action="start")


def terminer_trituration(*, reservation_id, auteur, quantite_reelle_kg, observation=""):
    return _transition(reservation_id=reservation_id, auteur=auteur, action="finish",
                       quantite_reelle_kg=quantite_reelle_kg, observation=observation)


def expirer_reservations():
    """À appeler chaque minute ; idempotent, traite aussi les anciennes demandes."""
    now = timezone.now()
    due = Reservation.objects.filter(statut="en_attente").filter(
        Q(expire_le__lte=now) | Q(debut_prevu__lte=now)
        | Q(expire_le__isnull=True, created_at__lte=now - _hold_duration())
    ).order_by("pk").values_list("pk", flat=True)
    count = 0
    for booking_id in due.iterator(chunk_size=200):
        with transaction.atomic(), _locked_booking(booking_id) as (booking, _lines):
            count += int(_expire(booking, timezone.now()))
    return count

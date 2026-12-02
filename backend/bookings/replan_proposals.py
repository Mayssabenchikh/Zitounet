"""Propositions de replanification après panne : générer → valider → notifier."""

import hashlib
import json
from datetime import datetime, timedelta

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext as _

from accounts.permissions import active_user, can_manage_mill
from core.validation import error, identifier
from mills.locking import lock_mill
from mills.models import Indisponibilite, LigneTrituration
from .models import NotificationReservation, Reservation
from .notifications import notifier
from .services import chercher_prochain_creneau, replanifier_reservation


def _start_candidate(booking):
    soon = timezone.now() + timedelta(minutes=5)
    return booking.debut_prevu if booking.debut_prevu > soon else soon


def _slot_from_same_mill(booking):
    mill_id = booking.ligne.huilerie_id
    lines = list(LigneTrituration.objects.filter(huilerie_id=mill_id, active=True).order_by("pk"))
    ordered = sorted(lines, key=lambda line: (0 if line.pk == booking.ligne_id else 1, line.pk))
    for line in ordered:
        try:
            slot = chercher_prochain_creneau(
                ligne_id=line.pk,
                quantite_kg=booking.quantite_estimee_kg,
                debut_prevu=_start_candidate(booking),
                attente_max_minutes=24 * 60,
            )
        except ValidationError:
            continue
        if slot:
            return {
                "huilerie_id": mill_id,
                "huilerie_nom": booking.ligne.huilerie.nom,
                "ligne_id": slot["ligne_id"],
                "quantite_kg": str(booking.quantite_estimee_kg),
                "debut_prevu": slot["debut_prevu"].isoformat(),
                "fin_prevue": slot["fin_prevue"].isoformat(),
                "duree_minutes": slot["duree_minutes"],
                "source": "meme_huilerie",
            }
    return None


def _slot_from_recommendations(booking):
    from mills.recommendations import RecommendationService

    position = booking.ligne.huilerie.position
    if position is None:
        return None
    result = RecommendationService.recommander(
        longitude=position.x,
        latitude=position.y,
        quantite_kg=booking.quantite_estimee_kg,
        debut_prevu=_start_candidate(booking),
        rayon_km=50,
        attente_max_minutes=24 * 60,
        huilerie_initiale_id=booking.ligne.huilerie_id,
        limite=1,
        inclure_fictives=booking.origine_donnees == "fictive"
        or booking.ligne.huilerie.origine_donnees == "fictive",
    )
    if not result["recommandations"]:
        return None
    item = result["recommandations"][0]
    return {
        "huilerie_id": item["huilerie"].pk,
        "huilerie_nom": item["huilerie"].nom,
        "ligne_id": item["ligne_id"],
        "quantite_kg": str(booking.quantite_estimee_kg),
        "debut_prevu": item["debut_prevu"].isoformat(),
        "fin_prevue": item["fin_prevue"].isoformat(),
        "duree_minutes": item["duree_minutes"],
        "source": "autre_huilerie",
        "verifie_le": result["verifie_le"].isoformat(),
    }


def generer_proposition_replanification(booking_id, *, indisponibilite_id=None):
    """Calcule une proposition et la notifie au propriétaire (pas à l'agriculteur)."""
    try:
        booking = Reservation.objects.select_related("ligne__huilerie").get(pk=booking_id)
    except Reservation.DoesNotExist:
        return None
    if booking.statut != Reservation.Statut.A_REPLANIFIER:
        return None
    incident = None
    if indisponibilite_id:
        incident = Indisponibilite.objects.filter(pk=indisponibilite_id).first()
    proposition = _slot_from_same_mill(booking) or _slot_from_recommendations(booking)
    if not proposition:
        return notifier(
            booking,
            [booking.ligne.huilerie.proprietaire_id],
            "proposition_replanification",
            motif=_("Aucune proposition automatique ; replanifiez manuellement."),
            indisponibilite=incident,
            cle_evenement=f"impact-vide:{booking.pk}:{booking.updated_at.isoformat()}",
            proposition={},
        )[0]
    payload = {key: value for key, value in proposition.items() if key != "verifie_le"}
    payload.update(reservation=booking.pk, revision=booking.updated_at.isoformat())
    key = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
    with transaction.atomic():
        lock_mill(booking.ligne.huilerie_id)
        current = Reservation.objects.select_related("ligne__huilerie").select_for_update(
            of=("self",)
        ).get(pk=booking.pk)
        if current.statut != Reservation.Statut.A_REPLANIFIER:
            return None
        return notifier(
            current,
            [current.ligne.huilerie.proprietaire_id],
            "proposition_replanification",
            motif=_("Proposition générée après incident ; validez avant d'informer l'agriculteur."),
            indisponibilite=incident,
            cle_evenement=key,
            proposition=proposition,
        )[0]


def generer_propositions_impact(booking_ids, *, indisponibilite_id=None):
    notices = []
    for booking_id in booking_ids:
        try:
            notice = generer_proposition_replanification(
                booking_id, indisponibilite_id=indisponibilite_id,
            )
        except Exception:
            continue
        if notice is not None:
            notices.append(notice)
    return notices


def proposition_en_attente(booking):
    return (
        NotificationReservation.objects.filter(
            reservation=booking,
            code=NotificationReservation.Code.PROPOSITION_REPLANIFICATION,
            destinataire_id=booking.ligne.huilerie.proprietaire_id,
        )
        .exclude(proposition={})
        .order_by("-created_at", "-pk")
        .first()
    )


def valider_proposition_replanification(*, auteur, reservation_id, notification_id=None):
    """Le propriétaire valide la proposition stockée → replanification → notif agriculteur."""
    actor = active_user(auteur)
    reservation_id = identifier(reservation_id)
    try:
        booking = Reservation.objects.select_related("ligne__huilerie").get(pk=reservation_id)
    except Reservation.DoesNotExist:
        error("booking_not_found", _("Réservation introuvable."))
    if not can_manage_mill(actor, booking.ligne.huilerie):
        error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
    if booking.statut != Reservation.Statut.A_REPLANIFIER:
        error("invalid_transition", _("Cette transition de réservation n'est pas autorisée."))
    if notification_id is not None:
        notice = NotificationReservation.objects.filter(
            pk=identifier(notification_id),
            reservation_id=booking.pk,
            code=NotificationReservation.Code.PROPOSITION_REPLANIFICATION,
        ).first()
    else:
        notice = proposition_en_attente(booking)
    if notice is None or not notice.proposition:
        error("proposal_missing", _("Aucune proposition de replanification à valider."))
    prop = notice.proposition
    try:
        debut = datetime.fromisoformat(prop["debut_prevu"])
        if timezone.is_naive(debut):
            error("invalid_datetime", _("Date invalide."))
        ligne_id = int(prop["ligne_id"])
    except (KeyError, TypeError, ValueError):
        error("invalid_proposal", _("Proposition de replanification invalide."))
    return replanifier_reservation(
        reservation_id=booking.pk,
        auteur=actor,
        debut_prevu=debut,
        ligne_id=ligne_id,
        motif=_("Proposition validée après incident."),
    )

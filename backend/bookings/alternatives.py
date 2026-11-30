"""Une proposition privée vérifiée au moment de la demande, sans réservation."""
import hashlib
import json

from django.db import transaction
from django.utils.translation import gettext as _

from accounts.permissions import active_user, can_manage_mill
from core.validation import error, identifier
from mills.locking import lock_mill
from .models import Reservation
from .notifications import notifier


def proposer_alternative(*, auteur, reservation_id, debut_prevu, rayon_km=50, attente_max_minutes=180):
    from mills.recommendations import RecommendationService

    actor = active_user(auteur)
    try:
        booking = Reservation.objects.select_related("ligne__huilerie").get(pk=identifier(reservation_id))
    except Reservation.DoesNotExist:
        error("booking_not_found", _("Réservation introuvable."))
    if actor.pk != booking.agriculteur_id and not can_manage_mill(actor, booking.ligne.huilerie):
        error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
    if booking.statut != "a_replanifier":
        error("invalid_transition", _("Cette transition de réservation n'est pas autorisée."))
    position = booking.ligne.huilerie.position
    if position is None:
        error("missing_location", _("La position de l'huilerie initiale est nécessaire pour proposer une alternative."))
    # La recherche libère ses verrous avant de verrouiller la réservation source.
    result = RecommendationService.recommander(longitude=position.x, latitude=position.y,
            quantite_kg=booking.quantite_estimee_kg, debut_prevu=debut_prevu, rayon_km=rayon_km,
            attente_max_minutes=attente_max_minutes, huilerie_initiale_id=booking.ligne.huilerie_id, limite=1,
            inclure_fictives=booking.origine_donnees == "fictive" or booking.ligne.huilerie.origine_donnees == "fictive")
    if not result["recommandations"]:
        error("no_alternative", _("Aucune autre huilerie compatible n'a été trouvée dans ces limites."))
    item = result["recommandations"][0]
    proposition = {"huilerie_id": item["huilerie"].pk, "huilerie_nom": item["huilerie"].nom,
                   "ligne_id": item["ligne_id"], "quantite_kg": str(booking.quantite_estimee_kg),
                   "debut_prevu": item["debut_prevu"].isoformat(), "fin_prevue": item["fin_prevue"].isoformat(),
                   "duree_minutes": item["duree_minutes"], "verifie_le": result["verifie_le"].isoformat()}
    with transaction.atomic():
        lock_mill(booking.ligne.huilerie_id)
        current = Reservation.objects.select_related("ligne__huilerie").select_for_update(of=("self",)).get(pk=booking.pk)
        if current.updated_at != booking.updated_at or current.statut != "a_replanifier":
            error("stale_booking", _("La réservation a changé. Relancez la recherche d'alternative."))
        actor = active_user(auteur)
        if actor.pk != current.agriculteur_id and not can_manage_mill(actor, current.ligne.huilerie):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        payload = {key: value for key, value in proposition.items() if key != "verifie_le"}
        payload.update(reservation=booking.pk, revision=booking.updated_at.isoformat())
        key = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
        return notifier(booking, [booking.agriculteur_id], "alternative", cle_evenement=key, proposition=proposition)[0]

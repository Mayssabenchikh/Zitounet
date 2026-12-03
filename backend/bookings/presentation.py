"""Actions proposées à l'interface ; chaque exécution reste revalidée en service."""

from django.utils import timezone

from accounts.permissions import can_manage_mill, can_operate_mill
from .services import TRANSITIONS, _deadline


def available_actions(booking, user):
    if not user or not user.is_authenticated or not user.is_active:
        return []
    now = timezone.now()
    if booking.statut == "en_attente" and _deadline(booking) <= now:
        return []
    mill = booking.ligne.huilerie
    own = booking.agriculteur_id == user.pk
    manager = can_manage_mill(user, mill)
    operator = can_operate_mill(user, mill)
    actions = []
    # Une seule action négative : Annuler (agriculteur ou gestionnaire).
    for name, internal, permitted in [
        ("confirmer", "confirm", manager and booking.debut_prevu > now),
        ("a-replanifier", "needs_reschedule", manager),
        ("annuler", "cancel", own or manager),
        ("replanifier", "reschedule", own or manager),
        ("retard", "mark_late", operator and booking.debut_prevu <= now),
        ("absent", "mark_absent", operator and booking.debut_prevu <= now),
        ("demarrer", "start", operator and booking.debut_prevu <= now),
        ("terminer", "finish", operator),
        ("valider-proposition", "reschedule", manager and booking.statut == "a_replanifier"),
    ]:
        if name == "valider-proposition":
            from .replan_proposals import proposition_en_attente
            if permitted and proposition_en_attente(booking) is not None:
                actions.append(name)
            continue
        if permitted and booking.statut in TRANSITIONS[internal][0]:
            actions.append(name)
    if operator and booking.statut == "terminee" and not hasattr(booking, "rapport_recolte"):
        actions.append("rapport-recolte")
    return actions

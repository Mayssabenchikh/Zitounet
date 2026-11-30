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
    for name, internal, permitted in [
        ("confirmer", "confirm", manager and booking.debut_prevu > now),
        ("refuser", "refuse", manager), ("a-replanifier", "needs_reschedule", manager),
        ("annuler", "cancel", own or manager), ("replanifier", "reschedule", own or manager),
        ("demarrer", "start", operator and booking.debut_prevu <= now),
        ("terminer", "finish", operator),
    ]:
        if permitted and booking.statut in TRANSITIONS[internal][0]:
            actions.append(name)
    return actions

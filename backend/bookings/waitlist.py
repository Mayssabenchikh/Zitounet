"""Liste d'attente FIFO par ligne et jour — promotion après absence / annulation."""

from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext as _

from accounts.permissions import active_user, can_manage_mill, is_admin
from core.validation import error, identifier
from mills.access import operational_mills
from mills.locking import lock_lines
from .models import ListeAttente
from .notifications import notifier
from .services import _availability, _integrity_guard, _quantity, creer_reservation


def _local_day(instant):
    return timezone.localtime(instant).date()


def rejoindre_liste_attente(*, agriculteur, ligne_id, quantite_kg, debut_souhaite, motif=""):
    actor = active_user(agriculteur)
    if actor.role != "agriculteur":
        error("permission_denied", _("Seuls les agriculteurs peuvent rejoindre la liste d'attente."))
    ligne_id = identifier(ligne_id)
    quantity = _quantity(quantite_kg)
    if timezone.is_naive(debut_souhaite):
        error("timezone_required", _("La date doit inclure un fuseau horaire."))
    if debut_souhaite <= timezone.now():
        error("past_slot", _("Le créneau doit être dans le futur."))
    day = _local_day(debut_souhaite)
    with transaction.atomic():
        line = lock_lines([ligne_id])[ligne_id]
        if not line.active or line.huilerie.statut != "active":
            error("inactive_line", _("Cette ligne est inactive."))
        existing = ListeAttente.objects.filter(
            ligne=line, agriculteur=actor, jour=day, statut__in=["en_attente", "proposee"],
        ).first()
        if existing:
            existing.quantite_estimee_kg = quantity
            existing.debut_souhaite = debut_souhaite
            existing.motif = motif or existing.motif
            existing.save(update_fields=["quantite_estimee_kg", "debut_souhaite", "motif", "updated_at"])
            return existing
        return ListeAttente.objects.create(
            agriculteur=actor, ligne=line, quantite_estimee_kg=quantity,
            jour=day, debut_souhaite=debut_souhaite, motif=motif or "",
        )


def annuler_liste_attente(*, agriculteur, entree_id, motif=""):
    actor = active_user(agriculteur)
    entree_id = identifier(entree_id)
    with transaction.atomic():
        try:
            entry = ListeAttente.objects.select_for_update().select_related("ligne__huilerie").get(pk=entree_id)
        except ListeAttente.DoesNotExist:
            error("waitlist_not_found", _("Entrée de liste d'attente introuvable."))
        if entry.agriculteur_id != actor.pk and not can_manage_mill(actor, entry.ligne.huilerie):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        if entry.statut not in {ListeAttente.Statut.EN_ATTENTE, ListeAttente.Statut.PROPOSEE}:
            error("invalid_transition", _("Cette entrée n'est plus active."))
        entry.statut = ListeAttente.Statut.ANNULEE
        entry.motif = motif or entry.motif
        entry.save(update_fields=["statut", "motif", "updated_at"])
        return entry


def listes_attente_visibles(user):
    actor = active_user(user)
    qs = ListeAttente.objects.select_related("ligne__huilerie", "agriculteur")
    if is_admin(actor):
        return qs
    if actor.role == "agriculteur":
        return qs.filter(agriculteur=actor)
    return qs.filter(ligne__huilerie__in=operational_mills(actor))


def _fits(entry, start, end, line):
    try:
        expected_end = _availability(line, entry.quantite_estimee_kg, start)
    except Exception:
        return False
    return expected_end <= end


def promouvoir_liste_attente(*, ligne_id, debut_prevu, fin_prevue):
    """FIFO : premier candidat dont la quantité tient dans le créneau libéré."""
    ligne_id = identifier(ligne_id)
    day = _local_day(debut_prevu)
    with _integrity_guard(), transaction.atomic():
        line = lock_lines([ligne_id])[ligne_id]
        candidates = (
            ListeAttente.objects.select_for_update()
            .filter(ligne_id=ligne_id, jour=day, statut=ListeAttente.Statut.EN_ATTENTE)
            .order_by("created_at", "pk")
        )
        chosen = None
        for entry in candidates:
            if _fits(entry, debut_prevu, fin_prevue, line):
                chosen = entry
                break
        if chosen is None:
            return None
        # Sortir de la sélection avant créer_reservation (qui reprend les verrous ligne).
        chosen_id = chosen.pk
        farmer = chosen.agriculteur
        quantity = chosen.quantite_estimee_kg
    booking = creer_reservation(
        agriculteur=farmer,
        ligne_id=ligne_id,
        quantite_kg=quantity,
        debut_prevu=debut_prevu,
    )
    ListeAttente.objects.filter(pk=chosen_id).update(
        statut=ListeAttente.Statut.PROMUE, reservation=booking,
    )
    notifier(
        booking,
        [farmer.pk, booking.ligne.huilerie.proprietaire_id],
        "liste_attente",
        motif=_("Créneau libéré attribué depuis la liste d'attente."),
        cle_evenement=f"waitlist:{chosen_id}:{booking.pk}",
        proposition={
            "liste_attente_id": chosen_id,
            "debut_prevu": booking.debut_prevu.isoformat(),
            "fin_prevue": booking.fin_prevue.isoformat(),
            "ligne_id": booking.ligne_id,
        },
    )
    return booking


def liberer_et_promouvoir(booking, *, slot_start=None, slot_end=None):
    """Après absence/annulation : tenter la promotion sur le créneau libéré."""
    start = slot_start or booking.debut_prevu
    end = slot_end or booking.fin_prevue
    now = timezone.now()
    # Si l'absence est constatée après le début prévu, on propose le reste utile du créneau.
    start = max(start, now + timedelta(minutes=1))
    if end <= start + timedelta(minutes=14):
        return None
    try:
        return promouvoir_liste_attente(
            ligne_id=booking.ligne_id, debut_prevu=start, fin_prevue=end,
        )
    except Exception:
        return None

from django.utils import timezone
from django.utils.translation import gettext as _
from django.utils import translation
from django.template.loader import render_to_string
from django.contrib.auth import get_user_model
import hashlib

from accounts.permissions import active_user
from core.email import send_after_commit, send_email
from core.validation import error, identifier
from .models import NotificationReservation


EMAIL_SUBJECTS = {
    "demande": _("Nouvelle demande de réservation"),
    "confirmation": _("Réservation confirmée"),
    "refus": _("Réservation refusée"),
    "annulation": _("Réservation annulée"),
    "replanifiee": _("Nouvel horaire demandé"),
    "replanification": _("Replanification nécessaire"),
    "panne": _("Panne affectant la réservation"),
    "incident_en_cours": _("Incident pendant la trituration"),
    "alternative": _("Autre huilerie proposée"),
    "proposition_replanification": _("Proposition de replanification à valider"),
    "liste_attente": _("Créneau proposé depuis la liste d'attente"),
    "en_retard": _("Agriculteur en retard"),
    "absent": _("Agriculteur absent"),
    "demarrage": _("La trituration a commencé"),
    "fin": _("La trituration est terminée"),
}


def _email_notification(reservation, recipient_id, code, motif=""):
    recipient = get_user_model().objects.filter(pk=recipient_id, is_active=True).only("email").first()
    if recipient is None or not recipient.email or code not in EMAIL_SUBJECTS:
        return
    context = {
        "booking_id": reservation.pk,
        "mill_name": reservation.ligne.huilerie.nom, "line_name": reservation.ligne.nom,
        "start": timezone.localtime(reservation.debut_prevu).strftime("%d/%m/%Y à %H:%M"),
        "motif": motif,
    }

    def deliver():
        with translation.override("fr"):
            context["subject"] = str(EMAIL_SUBJECTS[code])
            send_email(
                subject=context["subject"],
                text_body=render_to_string("bookings/notification_email.txt", context),
                html_body=render_to_string("bookings/notification_email.html", context),
                recipient=recipient.email,
            )

    send_after_commit(deliver)


def notifier(reservation, destinataires, code, *, motif="", indisponibilite=None,
             cle_evenement=None, proposition=None):
    notices = []
    for recipient in sorted(set(destinataires)):
        values = dict(reservation=reservation, motif=motif, indisponibilite=indisponibilite,
                      proposition=proposition or {})
        lookup = dict(destinataire_id=recipient, code=code, cle_evenement=cle_evenement)
        if cle_evenement:
            notice, created = NotificationReservation.objects.get_or_create(**lookup, defaults=values)
        else:
            notice = NotificationReservation.objects.create(**lookup, **values)
            created = True
        notices.append(notice)
        if created:
            _email_notification(reservation, recipient, code, motif)
    return notices


def notifier_replanification(reservation, motif, indisponibilite=None, *, cle_evenement=None):
    code = "panne" if indisponibilite and indisponibilite.nature == "panne" else "replanification"
    return notifier(reservation, [reservation.agriculteur_id], code, motif=motif,
                    indisponibilite=indisponibilite, cle_evenement=cle_evenement)[0]


def notifier_creation(reservation):
    """Send the request receipt to the farmer and the mill owner after commit."""
    for recipient in {reservation.agriculteur_id, reservation.ligne.huilerie.proprietaire_id}:
        _email_notification(reservation, recipient, "demande")


def notifier_incident_en_cours(reservation, huilerie, motif, indisponibilite=None):
    key = None
    if indisponibilite:
        payload = f"incident:{indisponibilite.pk}:{indisponibilite.fin.isoformat()}:{reservation.pk}"
        key = hashlib.sha256(payload.encode()).hexdigest()
    return notifier(reservation, [reservation.agriculteur_id, huilerie.proprietaire_id],
                    "incident_en_cours", motif=motif, indisponibilite=indisponibilite, cle_evenement=key)


def notifier_transition(reservation, ancien_statut, history):
    code = {
        "confirmee": "confirmation", "refusee": "refus", "annulee": "annulation",
        "en_retard": "en_retard", "absent": "absent",
    }.get(reservation.statut)
    if reservation.statut == "en_attente" and ancien_statut:
        code = "replanifiee"
    if reservation.statut == "en_cours":
        code = "demarrage"
    elif reservation.statut == "terminee":
        code = "fin"
    if not code:
        return
    if code in {"demarrage", "fin"}:
        recipients = {reservation.agriculteur_id, reservation.ligne.huilerie.proprietaire_id}
        for recipient in recipients:
            _email_notification(reservation, recipient, code, motif=history.motif)
        return
    recipients = [reservation.agriculteur_id]
    if code in {"annulation", "replanifiee", "en_retard", "absent"}:
        recipients.append(reservation.ligne.huilerie.proprietaire_id)
    notifier(reservation, recipients, code, motif=reservation.motif_decision,
             cle_evenement=f"historique:{history.pk}")


def notifications_utilisateur(*, utilisateur):
    actor = active_user(utilisateur)
    return NotificationReservation.objects.filter(destinataire=actor)


def marquer_notification_lue(*, utilisateur, notification_id):
    actor = active_user(utilisateur)
    notification_id = identifier(notification_id)
    # L'UPDATE conditionnel garantit l'idempotence sans verrouiller l'huilerie.
    owned = NotificationReservation.objects.filter(pk=notification_id, destinataire=actor)
    if not owned.exists():
        error("notification_not_found", _("Notification introuvable."))
    owned.filter(lu_le__isnull=True).update(lu_le=timezone.now())
    return owned.get()

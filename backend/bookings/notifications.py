from django.conf import settings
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


EMAIL_CODES = {
    "demande", "confirmation", "refus", "annulation", "replanifiee", "replanification",
    "panne", "incident_en_cours", "alternative", "proposition_replanification",
    "liste_attente", "en_retard", "absent", "demarrage", "fin", "rapport",
}


def _email_subject(code):
    return {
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
        "rapport": _("Rapport de récolte disponible"),
    }[code]


def _email_intro(code):
    """Texte d’introduction localisé selon le type d’événement."""
    return {
        "demande": _("Une nouvelle demande de réservation a été enregistrée."),
        "confirmation": _("Votre réservation a été confirmée par l’huilerie."),
        "refus": _("Votre demande de réservation a été refusée."),
        "annulation": _("La réservation a été annulée."),
        "replanifiee": _("Un nouvel horaire a été demandé pour cette réservation."),
        "replanification": _("Une replanification est nécessaire pour cette réservation."),
        "panne": _("Une panne affecte votre créneau : une replanification est nécessaire."),
        "incident_en_cours": _("Un incident est survenu pendant la trituration."),
        "alternative": _("Une autre huilerie compatible vous est proposée."),
        "proposition_replanification": _("Une proposition de replanification est prête à valider."),
        "liste_attente": _("Un créneau s’est libéré depuis la liste d’attente."),
        "en_retard": _("Un retard a été signalé pour cette réservation."),
        "absent": _("Une absence a été signalée pour cette réservation."),
        "demarrage": _("La trituration a démarré."),
        "fin": _("La trituration est terminée."),
        "rapport": _("Votre rapport de récolte est disponible après trituration."),
    }.get(code, _("Votre réservation a été mise à jour."))


def _email_notification(reservation, recipient_id, code, motif=""):
    recipient = get_user_model().objects.filter(pk=recipient_id, is_active=True).only(
        "email", "preferred_language",
    ).first()
    if recipient is None or not recipient.email or code not in EMAIL_CODES:
        return
    language = recipient.preferred_language if recipient.preferred_language in {"fr", "ar", "en"} else "fr"
    booking_url = f"{settings.ZITOUNET_FRONTEND_URL}/reservations"
    context = {
        "booking_id": reservation.pk,
        "mill_name": reservation.ligne.huilerie.nom,
        "line_name": reservation.ligne.nom,
        "start": timezone.localtime(reservation.debut_prevu).strftime("%d/%m/%Y %H:%M"),
        "end": timezone.localtime(reservation.fin_prevue).strftime("%d/%m/%Y %H:%M"),
        "motif": motif,
        "booking_url": booking_url,
        "language": language,
    }

    def deliver():
        with translation.override(language):
            payload = {
                **context,
                "subject": str(_email_subject(code)),
                "intro": str(_email_intro(code)),
                "cta": str(_("Ouvrir mes réservations")),
                "footer": str(_("La récolte, en confiance.")),
            }
            send_email(
                subject=payload["subject"],
                text_body=render_to_string("bookings/notification_email.txt", payload),
                html_body=render_to_string("bookings/notification_email.html", payload),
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

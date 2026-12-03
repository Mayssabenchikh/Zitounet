"""Génération et consultation des rapports de récolte post-trituration."""

from decimal import Decimal

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.translation import gettext as _

from accounts.permissions import active_user, can_operate_mill
from core.validation import error, identifier
from mills.gemini import conseil_qualite_huile
from .access import visible_bookings
from .models import OperationTrituration, RapportRecolte, Reservation
from .notifications import notifier


def _positive_decimal(value, *, code, message, places="0.01", allow_zero=False):
    try:
        amount = Decimal(str(value))
    except Exception:
        error(code, message)
    if not amount.is_finite():
        error(code, message)
    if allow_zero:
        if amount < 0:
            error(code, message)
    elif amount <= 0:
        error(code, message)
    return amount.quantize(Decimal(places))


def generer_rapport_recolte(
    *,
    reservation_id,
    auteur,
    quantite_reelle_kg,
    litres_reels,
    paiement_final_tnd,
    acidite_pct=None,
    commentaire="",
):
    actor = active_user(auteur)
    booking_id = identifier(reservation_id)
    quantity = _positive_decimal(quantite_reelle_kg, code="invalid_quantity", message=_("Quantité réelle invalide."))
    litres = _positive_decimal(litres_reels, code="invalid_litres", message=_("Litres d’huile invalides."))
    payment = _positive_decimal(
        paiement_final_tnd, code="invalid_payment", message=_("Paiement final invalide."),
        places="0.001", allow_zero=True,
    )
    acidity = None
    if acidite_pct not in (None, ""):
        acidity = _positive_decimal(
            acidite_pct, code="invalid_acidity", message=_("Acidité invalide."), allow_zero=True,
        )
        if acidity >= 100:
            error("invalid_acidity", _("L’acidité doit être inférieure à 100 %."))
    note = (commentaire or "").strip()
    if len(note) > 5000:
        error("comment_too_long", _("Commentaire trop long."))

    with transaction.atomic():
        booking = get_object_or_404(
            Reservation.objects.select_related("ligne__huilerie", "operation"),
            pk=booking_id,
        )
        if not can_operate_mill(actor, booking.ligne.huilerie):
            error("forbidden", _("Action non autorisée."))
        if booking.statut != Reservation.Statut.TERMINEE:
            error("booking_not_finished", _("La trituration doit être terminée avant le rapport."))
        if hasattr(booking, "rapport_recolte"):
            error("report_exists", _("Un rapport a déjà été envoyé pour cette réservation."))
        try:
            operation = booking.operation
        except OperationTrituration.DoesNotExist:
            error("operation_missing", _("Aucune opération de trituration associée."))

        if operation.quantite_reelle_kg is None:
            operation.quantite_reelle_kg = quantity
            operation.save(update_fields=["quantite_reelle_kg"])

        advice = _generer_conseil_ia(booking=booking, quantity=quantity, litres=litres, acidity=acidity)
        report = RapportRecolte.objects.create(
            reservation=booking,
            operation=operation,
            auteur=actor,
            quantite_reelle_kg=quantity,
            litres_reels=litres,
            paiement_final_tnd=payment,
            acidite_pct=acidity,
            commentaire=note,
            conseil_ia=advice,
        )
        notifier(
            booking,
            [booking.agriculteur_id],
            "rapport",
            motif=note,
            cle_evenement=f"rapport:{report.pk}",
        )
        return report


def _generer_conseil_ia(*, booking, quantity, litres, acidity):
    variety = booking.type_olive
    language = getattr(booking.agriculteur, "preferred_language", None) or "fr"
    advice = conseil_qualite_huile(
        quantite_kg=quantity,
        litres=litres,
        acidite_pct=acidity,
        type_olive_nom=None if variety is None else variety.nom_fr,
        litres_estimes=booking.litres_estimes,
        language=language,
    )
    return advice.get("texte") or ""


def assurer_conseil_ia(report: RapportRecolte) -> RapportRecolte:
    """Complète le conseil IA si absent (rapports créés avant la fonctionnalité)."""
    if (report.conseil_ia or "").strip():
        return report
    booking = report.reservation
    advice = _generer_conseil_ia(
        booking=booking,
        quantity=report.quantite_reelle_kg,
        litres=report.litres_reels,
        acidity=report.acidite_pct,
    )
    if not advice:
        return report
    report.conseil_ia = advice
    report.save(update_fields=["conseil_ia"])
    return report


def rapports_visibles(user):
    actor = active_user(user)
    reports = RapportRecolte.objects.select_related(
        "reservation__ligne__huilerie", "reservation__type_olive", "reservation__agriculteur", "auteur",
    )
    if actor.role == "agriculteur" and not getattr(actor, "is_administrator", False):
        return reports.filter(reservation__agriculteur=actor)
    bookings = visible_bookings(actor)
    return reports.filter(reservation__in=bookings)


def marquer_rapport_lu(*, utilisateur, rapport_id):
    actor = active_user(utilisateur)
    report = get_object_or_404(rapports_visibles(actor), pk=identifier(rapport_id))
    report = assurer_conseil_ia(report)
    if actor.role == "agriculteur" and report.lu_le is None:
        report.lu_le = timezone.now()
        report.save(update_fields=["lu_le"])
    return report

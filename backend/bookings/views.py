"""Vues MVT (HTML) pour la consultation et les actions sur les réservations."""

from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.core.exceptions import ValidationError
from django.core.paginator import Paginator
from django.shortcuts import get_object_or_404, redirect, render
from django.utils.translation import gettext as _
from django.views.decorators.http import require_http_methods

from core.mvt import apply_service_error
from . import services
from .access import visible_bookings
from .forms import BookingCancelForm, BookingReasonForm, BookingRescheduleForm, FinishOperationForm
from .models import Reservation
from .presentation import available_actions


@login_required
@require_http_methods(["GET"])
def booking_list(request):
    bookings = visible_bookings(request.user).select_related(
        "ligne__huilerie", "agriculteur",
    ).order_by("debut_prevu", "pk")
    statut = request.GET.get("statut")
    if statut in dict(Reservation.Statut.choices):
        bookings = bookings.filter(statut=statut)
    page = Paginator(bookings, 15).get_page(request.GET.get("page"))
    return render(
        request,
        "bookings/booking_list.html",
        {
            "page": page,
            "bookings": page.object_list,
            "statuts": Reservation.Statut.choices,
            "statut_filtre": statut or "",
        },
    )


@login_required
@require_http_methods(["GET", "POST"])
def booking_detail(request, pk):
    booking = get_object_or_404(
        visible_bookings(request.user).select_related("ligne__huilerie", "agriculteur"),
        pk=pk,
    )
    actions = available_actions(booking, request.user)
    reason_form = BookingReasonForm(prefix="reason")
    cancel_form = BookingCancelForm(prefix="cancel")
    reschedule_form = BookingRescheduleForm(booking.ligne.huilerie, prefix="reschedule")
    finish_form = FinishOperationForm(prefix="finish")

    if request.method == "POST":
        action = request.POST.get("action")
        try:
            if action == "confirmer" and "confirmer" in actions:
                services.confirmer_reservation(reservation_id=pk, auteur=request.user)
                messages.success(request, _("Réservation confirmée."))
            elif action == "refuser" and "refuser" in actions:
                reason_form = BookingReasonForm(request.POST, prefix="reason")
                if reason_form.is_valid():
                    services.refuser_reservation(
                        reservation_id=pk,
                        auteur=request.user,
                        motif=reason_form.cleaned_data["motif"],
                    )
                    messages.success(request, _("Réservation refusée."))
                else:
                    return _detail_response(
                        request, booking, actions, reason_form, cancel_form,
                        reschedule_form, finish_form,
                    )
            elif action == "annuler" and "annuler" in actions:
                cancel_form = BookingCancelForm(request.POST, prefix="cancel")
                if cancel_form.is_valid():
                    services.annuler_reservation(
                        reservation_id=pk,
                        auteur=request.user,
                        motif=cancel_form.cleaned_data.get("motif", ""),
                    )
                    messages.success(request, _("Réservation annulée."))
                else:
                    return _detail_response(
                        request, booking, actions, reason_form, cancel_form,
                        reschedule_form, finish_form,
                    )
            elif action == "a-replanifier" and "a-replanifier" in actions:
                reason_form = BookingReasonForm(request.POST, prefix="reason")
                if reason_form.is_valid():
                    services.signaler_replanification(
                        reservation_id=pk,
                        auteur=request.user,
                        motif=reason_form.cleaned_data["motif"],
                    )
                    messages.success(request, _("Réservation marquée à replanifier."))
                else:
                    return _detail_response(
                        request, booking, actions, reason_form, cancel_form,
                        reschedule_form, finish_form,
                    )
            elif action == "replanifier" and "replanifier" in actions:
                reschedule_form = BookingRescheduleForm(
                    booking.ligne.huilerie, request.POST, prefix="reschedule",
                )
                if reschedule_form.is_valid():
                    ligne = reschedule_form.cleaned_data.get("ligne")
                    services.replanifier_reservation(
                        reservation_id=pk,
                        auteur=request.user,
                        debut_prevu=reschedule_form.cleaned_data["debut_prevu"],
                        ligne_id=ligne.pk if ligne else None,
                        motif=reschedule_form.cleaned_data.get("motif", ""),
                    )
                    messages.success(request, _("Réservation replanifiée."))
                else:
                    return _detail_response(
                        request, booking, actions, reason_form, cancel_form,
                        reschedule_form, finish_form,
                    )
            elif action == "demarrer" and "demarrer" in actions:
                services.demarrer_trituration(reservation_id=pk, auteur=request.user)
                messages.success(request, _("Trituration démarrée."))
            elif action == "terminer" and "terminer" in actions:
                finish_form = FinishOperationForm(request.POST, prefix="finish")
                if finish_form.is_valid():
                    services.terminer_trituration(
                        reservation_id=pk,
                        auteur=request.user,
                        quantite_reelle_kg=finish_form.cleaned_data["quantite_reelle_kg"],
                        observation=finish_form.cleaned_data.get("observation", ""),
                    )
                    messages.success(request, _("Trituration terminée."))
                else:
                    return _detail_response(
                        request, booking, actions, reason_form, cancel_form,
                        reschedule_form, finish_form,
                    )
            else:
                messages.error(request, _("Action non autorisée pour cette réservation."))
                return redirect("booking_detail", pk=pk)
            return redirect("booking_detail", pk=pk)
        except ValidationError as exc:
            form = reason_form
            if action == "annuler":
                form = cancel_form
            elif action == "replanifier":
                form = reschedule_form
            elif action == "terminer":
                form = finish_form
            apply_service_error(form, exc)
            return _detail_response(
                request, booking, actions, reason_form, cancel_form,
                reschedule_form, finish_form,
            )

    return _detail_response(
        request, booking, actions, reason_form, cancel_form, reschedule_form, finish_form,
    )


def _detail_response(request, booking, actions, reason_form, cancel_form, reschedule_form, finish_form):
    history = booking.historique.select_related("auteur").order_by("-created_at", "-pk")[:20]
    return render(
        request,
        "bookings/booking_detail.html",
        {
            "booking": booking,
            "actions": actions,
            "reason_form": reason_form,
            "cancel_form": cancel_form,
            "reschedule_form": reschedule_form,
            "finish_form": finish_form,
            "history": history,
        },
    )

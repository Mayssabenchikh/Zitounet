"""Vues MVT (HTML) pour le catalogue public des huileries et la demande de créneau."""

from django.contrib import messages
from django.core.exceptions import ValidationError
from django.core.paginator import Paginator
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils.translation import gettext as _
from django.views.decorators.http import require_http_methods

from bookings import services as booking_services
from core.mvt import apply_service_error
from .forms import MillSearchForm, ReservationCreateForm
from .geography import rechercher_huileries
from .models import Huilerie


@require_http_methods(["GET"])
def mill_list(request):
    form = MillSearchForm(request.GET or None)
    gouvernorat = None
    if form.is_valid():
        gouvernorat = form.cleaned_data.get("gouvernorat") or None
    queryset = rechercher_huileries(gouvernorat=gouvernorat).prefetch_related("lignes")
    page = Paginator(queryset, 12).get_page(request.GET.get("page"))
    return render(
        request,
        "mills/mill_list.html",
        {"form": form, "page": page, "mills": page.object_list},
    )


@require_http_methods(["GET", "POST"])
def mill_detail(request, pk):
    mill = get_object_or_404(
        Huilerie.objects.prefetch_related("lignes"),
        pk=pk,
        statut=Huilerie.Statut.ACTIVE,
    )
    form = ReservationCreateForm(mill, request.POST or None)
    if request.method == "POST":
        if not request.user.is_authenticated:
            messages.warning(request, _("Connectez-vous pour réserver un créneau."))
            return redirect(f"{reverse('login')}?next={request.path}")
        if form.is_valid():
            try:
                booking = booking_services.creer_reservation(
                    agriculteur=request.user,
                    ligne_id=form.cleaned_data["ligne"].pk,
                    quantite_kg=form.cleaned_data["quantite_kg"],
                    debut_prevu=form.cleaned_data["debut_prevu"],
                )
                messages.success(request, _("Demande de réservation créée."))
                return redirect("booking_detail", pk=booking.pk)
            except ValidationError as exc:
                apply_service_error(form, exc)
    lines = mill.lignes.filter(active=True).order_by("nom", "pk")
    return render(
        request,
        "mills/mill_detail.html",
        {
            "mill": mill,
            "lines": lines,
            "form": form,
            "can_book": request.user.is_authenticated and getattr(request.user, "role", None) == "agriculteur",
        },
    )

"""Formulaires Django pour la consultation et la réservation d'huileries."""

from django import forms
from django.utils.translation import gettext_lazy as _

from core.mvt import make_aware_local
from .models import Huilerie, LigneTrituration


class MillSearchForm(forms.Form):
    gouvernorat = forms.CharField(
        label=_("Gouvernorat"),
        max_length=100,
        required=False,
        widget=forms.TextInput(attrs={"placeholder": _("ex. Sfax")}),
    )


class ReservationCreateForm(forms.Form):
    ligne = forms.ModelChoiceField(
        label=_("Ligne de trituration"),
        queryset=LigneTrituration.objects.none(),
    )
    quantite_kg = forms.DecimalField(
        label=_("Quantité estimée (kg)"),
        max_digits=10,
        decimal_places=2,
        min_value=0.01,
    )
    debut_prevu = forms.DateTimeField(
        label=_("Début prévu"),
        widget=forms.DateTimeInput(attrs={"type": "datetime-local"}, format="%Y-%m-%dT%H:%M"),
        input_formats=["%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"],
    )

    def __init__(self, mill: Huilerie, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.mill = mill
        self.fields["ligne"].queryset = mill.lignes.filter(active=True).order_by("nom", "pk")

    def clean_debut_prevu(self):
        return make_aware_local(self.cleaned_data["debut_prevu"])

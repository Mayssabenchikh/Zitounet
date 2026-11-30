"""Formulaires Django pour les actions sur les réservations."""

from django import forms
from django.utils.translation import gettext_lazy as _

from core.mvt import make_aware_local
from mills.models import LigneTrituration


class BookingReasonForm(forms.Form):
    motif = forms.CharField(
        label=_("Motif"),
        max_length=2000,
        widget=forms.Textarea(attrs={"rows": 3}),
    )


class BookingCancelForm(forms.Form):
    motif = forms.CharField(
        label=_("Motif (optionnel)"),
        max_length=2000,
        required=False,
        widget=forms.Textarea(attrs={"rows": 2}),
    )


class BookingRescheduleForm(forms.Form):
    debut_prevu = forms.DateTimeField(
        label=_("Nouveau début"),
        widget=forms.DateTimeInput(attrs={"type": "datetime-local"}, format="%Y-%m-%dT%H:%M"),
        input_formats=["%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"],
    )
    ligne = forms.ModelChoiceField(
        label=_("Ligne (optionnel)"),
        queryset=LigneTrituration.objects.none(),
        required=False,
    )
    motif = forms.CharField(
        label=_("Motif (optionnel)"),
        max_length=2000,
        required=False,
        widget=forms.Textarea(attrs={"rows": 2}),
    )

    def __init__(self, mill, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["ligne"].queryset = mill.lignes.filter(active=True).order_by("nom", "pk")

    def clean_debut_prevu(self):
        return make_aware_local(self.cleaned_data["debut_prevu"])


class FinishOperationForm(forms.Form):
    quantite_reelle_kg = forms.DecimalField(
        label=_("Quantité réelle (kg)"),
        max_digits=10,
        decimal_places=2,
        min_value=0.01,
    )
    observation = forms.CharField(
        label=_("Observation"),
        max_length=5000,
        required=False,
        widget=forms.Textarea(attrs={"rows": 2}),
    )

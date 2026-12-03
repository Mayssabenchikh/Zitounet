import math
from datetime import datetime
from decimal import Decimal

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.translation import gettext as _
from rest_framework import serializers
from core.serializers import StrictInputMixin

from .coordinates import (
    MAX_LATITUDE, MAX_LONGITUDE, MIN_LATITUDE, MIN_LONGITUDE,
    valider_coordonnees, valider_rayon,
)
from .models import Huilerie, TypeOlive


class FiniteFloatField(serializers.FloatField):
    def to_internal_value(self, data):
        if isinstance(data, bool):
            self.fail("invalid")
        value = super().to_internal_value(data)
        if not math.isfinite(value):
            raise serializers.ValidationError(_("Un nombre fini est requis."), code="not_finite")
        return value


class GPSRequestSerializer(serializers.Serializer):
    longitude = FiniteFloatField(min_value=MIN_LONGITUDE, max_value=MAX_LONGITUDE)
    latitude = FiniteFloatField(min_value=MIN_LATITUDE, max_value=MAX_LATITUDE)

    def validate(self, attrs):
        attrs["longitude"], attrs["latitude"] = valider_coordonnees(
            longitude=attrs["longitude"], latitude=attrs["latitude"],
        )
        return attrs


class NearbyRequestSerializer(GPSRequestSerializer):
    rayon_km = FiniteFloatField(default=50, min_value=0, max_value=500)
    gouvernorat = serializers.CharField(max_length=100, required=False)

    def validate_rayon_km(self, value):
        return valider_rayon(value)


class MillFilterSerializer(serializers.Serializer):
    gouvernorat = serializers.CharField(max_length=100, required=False)


class AwareDateTimeField(serializers.DateTimeField):
    def to_internal_value(self, data):
        try:
            parsed = parse_datetime(data) if isinstance(data, str) else data
        except ValueError:
            parsed = None
        if isinstance(parsed, datetime) and timezone.is_naive(parsed):
            raise serializers.ValidationError(
                _("La date doit inclure un fuseau horaire."), code="timezone_required",
            )
        return super().to_internal_value(data)


class AvailabilityRequestSerializer(serializers.Serializer):
    quantite_kg = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))
    debut_prevu = AwareDateTimeField()

    def validate_debut_prevu(self, value):
        if value <= timezone.now():
            raise serializers.ValidationError(_("Le créneau doit être dans le futur."), code="past_slot")
        return value


class StrictIntegerField(serializers.IntegerField):
    def to_internal_value(self, data):
        if isinstance(data, bool):
            self.fail("invalid")
        return super().to_internal_value(data)


class RecommendationRequestSerializer(GPSRequestSerializer, AvailabilityRequestSerializer):
    rayon_km = FiniteFloatField(default=50, min_value=0, max_value=500)
    attente_max_minutes = StrictIntegerField(default=180, min_value=0, max_value=10080)
    huilerie_initiale_id = StrictIntegerField(required=False, min_value=1, max_value=9223372036854775807)
    limite = StrictIntegerField(default=5, min_value=1, max_value=20)
    contexte = serializers.ChoiceField(choices=["saturation", "panne"], default="saturation", required=False)

    def validate_rayon_km(self, value):
        return valider_rayon(value)


class CalendarRequestSerializer(StrictInputMixin, AvailabilityRequestSerializer):
    fin = AwareDateTimeField()
    limite = StrictIntegerField(default=12, min_value=1, max_value=20)


class TypeOliveSerializer(serializers.ModelSerializer):
    nom = serializers.SerializerMethodField()

    class Meta:
        model = TypeOlive
        fields = ["id", "code", "nom", "nom_fr", "nom_ar", "nom_en", "rendement_huile_pct"]
        read_only_fields = fields

    def get_nom(self, instance):
        request = self.context.get("request")
        language = "fr"
        if request is not None:
            user = getattr(request, "user", None)
            language = getattr(user, "preferred_language", None) or getattr(request, "LANGUAGE_CODE", None) or "fr"
        return instance.label(str(language))


class TypeOliveCreateSerializer(StrictInputMixin, serializers.Serializer):
    nom_fr = serializers.CharField(max_length=80)
    nom_ar = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    nom_en = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    rendement_huile_pct = serializers.DecimalField(
        max_digits=5, decimal_places=2, required=False, min_value=Decimal("0.01"), max_value=Decimal("99.99"),
    )


class HarvestEstimateSerializer(StrictInputMixin, serializers.Serializer):
    type_olive_id = StrictIntegerField(min_value=1, max_value=9223372036854775807)
    quantite_kg = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))


class HuilerieCarteSerializer(serializers.ModelSerializer):
    longitude = serializers.SerializerMethodField()
    latitude = serializers.SerializerMethodField()
    distance_km = serializers.SerializerMethodField()
    photo_url = serializers.SerializerMethodField()
    capacite_totale_kg_h = serializers.IntegerField(read_only=True)
    nombre_lignes_actives = serializers.IntegerField(read_only=True)

    class Meta:
        model = Huilerie
        fields = ["id", "nom", "adresse", "gouvernorat", "telephone", "statut", "longitude",
                  "latitude", "distance_km", "capacite_totale_kg_h", "nombre_lignes_actives", "photo_url",
                  "tarif_trituration_tnd_kg"]
        read_only_fields = fields

    def get_longitude(self, instance):
        return instance.position.x if instance.position else None

    def get_latitude(self, instance):
        return instance.position.y if instance.position else None

    def get_distance_km(self, instance):
        distance = getattr(instance, "distance", None)
        return round(distance.km, 3) if distance is not None else None

    def get_photo_url(self, instance):
        if not instance.photo:
            return None
        return instance.photo.url

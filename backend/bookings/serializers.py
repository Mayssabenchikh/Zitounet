from decimal import Decimal

from rest_framework import serializers

from core.serializers import InputSerializer, StrictInputMixin
from mills.serializers import AvailabilityRequestSerializer, AwareDateTimeField, StrictIntegerField, FiniteFloatField
from .models import (
    HistoriqueReservation, ListeAttente, NotificationReservation, OperationTrituration,
    RapportRecolte, Reservation,
)
from .presentation import available_actions
from .statistics import periode_par_defaut
from django.utils.translation import gettext as _
from datetime import timedelta


class BookingSerializer(serializers.ModelSerializer):
    actions_autorisees = serializers.SerializerMethodField()
    proposition_replanification = serializers.SerializerMethodField()

    def get_actions_autorisees(self, booking):
        request = self.context.get("request")
        return available_actions(booking, request.user if request else None)

    def get_proposition_replanification(self, booking):
        if booking.statut != Reservation.Statut.A_REPLANIFIER:
            return None
        from .replan_proposals import proposition_en_attente
        notice = proposition_en_attente(booking)
        if notice is None:
            return None
        return {"notification_id": notice.pk, **(notice.proposition or {})}

    huilerie_id = serializers.IntegerField(source="ligne.huilerie_id", read_only=True)
    huilerie_nom = serializers.CharField(source="ligne.huilerie.nom", read_only=True)
    huilerie_longitude = serializers.SerializerMethodField()
    huilerie_latitude = serializers.SerializerMethodField()
    ligne_nom = serializers.CharField(source="ligne.nom", read_only=True)
    statut_libelle = serializers.CharField(source="get_statut_display", read_only=True)

    def get_huilerie_longitude(self, booking):
        position = booking.ligne.huilerie.position
        return None if position is None else position.x

    def get_huilerie_latitude(self, booking):
        position = booking.ligne.huilerie.position
        return None if position is None else position.y

    type_olive_nom = serializers.SerializerMethodField()
    has_rapport = serializers.SerializerMethodField()

    def get_type_olive_nom(self, booking):
        variety = booking.type_olive
        if variety is None:
            return None
        request = self.context.get("request")
        language = "fr"
        if request is not None:
            user = getattr(request, "user", None)
            language = getattr(user, "preferred_language", None) or getattr(request, "LANGUAGE_CODE", None) or "fr"
        return variety.label(str(language))

    def get_has_rapport(self, booking):
        return hasattr(booking, "rapport_recolte")

    class Meta:
        model = Reservation
        fields = ["id", "agriculteur_id", "huilerie_id", "huilerie_nom", "huilerie_longitude",
                  "huilerie_latitude", "ligne_id", "ligne_nom",
                  "quantite_estimee_kg", "type_olive_id", "type_olive_nom",
                  "rendement_huile_pct_applique", "litres_estimes", "tarif_tnd_kg_applique",
                  "paiement_estime_tnd", "debut_prevu", "fin_prevue", "statut", "statut_libelle",
                  "expire_le", "motif_decision", "created_at", "updated_at", "actions_autorisees",
                  "estimation_duree", "proposition_replanification", "has_rapport"]
        read_only_fields = fields


class BookingCreateSerializer(StrictInputMixin, AvailabilityRequestSerializer):
    ligne_id = StrictIntegerField(min_value=1, max_value=9223372036854775807)
    type_olive_id = StrictIntegerField(min_value=1, max_value=9223372036854775807)


class BookingFilterSerializer(InputSerializer):
    page = StrictIntegerField(min_value=1, required=False)
    page_size = StrictIntegerField(min_value=1, max_value=100, required=False)
    statut = serializers.ChoiceField(choices=Reservation.Statut.choices, required=False)
    huilerie_id = StrictIntegerField(min_value=1, max_value=9223372036854775807, required=False)
    debut_apres = AwareDateTimeField(required=False)
    debut_avant = AwareDateTimeField(required=False)
    fin_apres = AwareDateTimeField(required=False)


class BookingReasonSerializer(InputSerializer):
    motif = serializers.CharField(max_length=2000)


class CancelSerializer(InputSerializer):
    motif = serializers.CharField(max_length=2000, allow_blank=True, default="")


class RescheduleSerializer(InputSerializer):
    debut_prevu = AwareDateTimeField()
    ligne_id = StrictIntegerField(min_value=1, max_value=9223372036854775807, required=False)
    motif = serializers.CharField(max_length=2000, allow_blank=True, default="")


class FinishSerializer(InputSerializer):
    quantite_reelle_kg = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))
    observation = serializers.CharField(max_length=5000, allow_blank=True, default="")


class HarvestReportCreateSerializer(InputSerializer):
    quantite_reelle_kg = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))
    litres_reels = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))
    paiement_final_tnd = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=Decimal("0"))
    acidite_pct = serializers.DecimalField(
        max_digits=5, decimal_places=2, min_value=Decimal("0"), max_value=Decimal("99.99"),
        required=False, allow_null=True,
    )
    commentaire = serializers.CharField(max_length=5000, allow_blank=True, default="")


class HarvestReportSerializer(serializers.ModelSerializer):
    reservation_id = serializers.IntegerField(read_only=True)
    huilerie_nom = serializers.CharField(source="reservation.ligne.huilerie.nom", read_only=True)
    type_olive_nom = serializers.SerializerMethodField()
    quantite_estimee_kg = serializers.DecimalField(
        source="reservation.quantite_estimee_kg", max_digits=10, decimal_places=2, read_only=True,
    )
    litres_estimes = serializers.DecimalField(
        source="reservation.litres_estimes", max_digits=10, decimal_places=2, read_only=True, allow_null=True,
    )
    paiement_estime_tnd = serializers.DecimalField(
        source="reservation.paiement_estime_tnd", max_digits=12, decimal_places=3, read_only=True, allow_null=True,
    )
    debut_prevu = serializers.DateTimeField(source="reservation.debut_prevu", read_only=True)
    fin_prevue = serializers.DateTimeField(source="reservation.fin_prevue", read_only=True)

    def get_type_olive_nom(self, report):
        variety = report.reservation.type_olive
        return None if variety is None else variety.nom_fr

    class Meta:
        model = RapportRecolte
        fields = [
            "id", "reservation_id", "huilerie_nom", "type_olive_nom",
            "quantite_estimee_kg", "quantite_reelle_kg",
            "litres_estimes", "litres_reels",
            "paiement_estime_tnd", "paiement_final_tnd",
            "acidite_pct", "commentaire", "conseil_ia", "envoye_le", "lu_le",
            "debut_prevu", "fin_prevue",
        ]
        read_only_fields = fields


class HistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = HistoriqueReservation
        fields = ["id", "reservation_id", "auteur_id", "ancien_statut", "nouveau_statut",
                  "ancien_debut_prevu", "ancien_fin_prevue", "nouveau_debut_prevu", "nouveau_fin_prevue",
                  "ancienne_ligne_id", "nouvelle_ligne_id", "motif", "created_at"]
        read_only_fields = fields


class OperationSerializer(serializers.ModelSerializer):
    class Meta:
        model = OperationTrituration
        fields = ["id", "reservation_id", "agent_id", "quantite_reelle_kg", "debut_reel", "fin_reelle", "observation",
                  "origine_donnees", "qualifie_le", "qualifie_par_id"]
        read_only_fields = fields


class NotificationSerializer(serializers.ModelSerializer):
    message = serializers.CharField(read_only=True)

    class Meta:
        model = NotificationReservation
        fields = ["id", "reservation_id", "indisponibilite_id", "code", "message", "motif", "created_at", "lu_le", "proposition"]
        read_only_fields = fields


class IndicatorFilterSerializer(InputSerializer):
    debut = AwareDateTimeField(required=False)
    fin = AwareDateTimeField(required=False)
    huilerie_id = StrictIntegerField(min_value=1, max_value=9223372036854775807, required=False)
    inclure_fictives = serializers.BooleanField(default=False)

    def validate(self, data):
        if ("debut" in data) != ("fin" in data):
            raise serializers.ValidationError(_("Le début et la fin de période doivent être fournis ensemble."), code="incomplete_period")
        if "debut" not in data:
            data["debut"], data["fin"] = periode_par_defaut()
        if not timedelta(0) < data["fin"] - data["debut"] <= timedelta(days=366):
            raise serializers.ValidationError(_("La période doit être positive et ne pas dépasser 366 jours."), code="invalid_period")
        return data


class AlternativeSerializer(InputSerializer):
    debut_prevu = AwareDateTimeField()
    rayon_km = FiniteFloatField(default=50, min_value=.01, max_value=500)
    attente_max_minutes = StrictIntegerField(default=180, min_value=0, max_value=10080)


class WaitlistCreateSerializer(InputSerializer):
    ligne_id = StrictIntegerField(min_value=1, max_value=9223372036854775807)
    quantite_kg = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))
    debut_souhaite = AwareDateTimeField()
    motif = serializers.CharField(max_length=2000, allow_blank=True, default="")


class WaitlistSerializer(serializers.ModelSerializer):
    huilerie_id = serializers.IntegerField(source="ligne.huilerie_id", read_only=True)
    huilerie_nom = serializers.CharField(source="ligne.huilerie.nom", read_only=True)
    ligne_nom = serializers.CharField(source="ligne.nom", read_only=True)
    statut_libelle = serializers.CharField(source="get_statut_display", read_only=True)

    class Meta:
        model = ListeAttente
        fields = ["id", "agriculteur_id", "huilerie_id", "huilerie_nom", "ligne_id", "ligne_nom",
                  "quantite_estimee_kg", "jour", "debut_souhaite", "statut", "statut_libelle",
                  "reservation_id", "motif", "created_at", "updated_at"]
        read_only_fields = fields


class ValidateProposalSerializer(InputSerializer):
    notification_id = StrictIntegerField(min_value=1, max_value=9223372036854775807, required=False)

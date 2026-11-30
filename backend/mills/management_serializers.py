from rest_framework import serializers

from core.serializers import InputSerializer, StrictInputMixin
from accounts.permissions import can_manage_members, can_manage_mill, can_operate_mill, can_report_breakdown
from .models import Huilerie, HuilerieMembre, Indisponibilite, LigneTrituration, PlageOuverture
from .serializers import AwareDateTimeField, HuilerieCarteSerializer, StrictIntegerField


class ManagedMillSerializer(HuilerieCarteSerializer):
    permissions = serializers.SerializerMethodField()

    def get_permissions(self, mill):
        request = self.context.get("request")
        user = request.user if request else None
        if not user or not user.is_authenticated:
            return {}
        editable = can_manage_mill(user, mill) and mill.statut != Huilerie.Statut.ARCHIVEE
        return {"gerer": editable, "operer": can_operate_mill(user, mill),
                "signaler_panne": editable and can_report_breakdown(user, mill),
                "gerer_membres": editable and can_manage_members(user, mill)}

    class Meta:
        model = Huilerie
        fields = ["id", "proprietaire_id", "nom", "adresse", "gouvernorat", "telephone", "statut",
                  "archivee_le", "longitude", "latitude", "created_at", "permissions"]
        read_only_fields = fields


class MillInputSerializer(StrictInputMixin, serializers.ModelSerializer):
    class Meta:
        model = Huilerie
        fields = ["nom", "adresse", "gouvernorat", "telephone"]


class MillPatchSerializer(MillInputSerializer):
    statut = serializers.ChoiceField(choices=Huilerie.Statut.choices, required=False)

    class Meta(MillInputSerializer.Meta):
        fields = [*MillInputSerializer.Meta.fields, "statut"]


class MillCreateSerializer(MillInputSerializer):
    proprietaire_id = StrictIntegerField(required=False, min_value=1, max_value=9223372036854775807)

    class Meta(MillInputSerializer.Meta):
        fields = [*MillInputSerializer.Meta.fields, "proprietaire_id"]


class LineSerializer(serializers.ModelSerializer):
    class Meta:
        model = LigneTrituration
        fields = ["id", "huilerie_id", "nom", "capacite_kg_h", "tampon_minutes", "active"]
        read_only_fields = fields


class LineInputSerializer(StrictInputMixin, serializers.ModelSerializer):
    capacite_kg_h = StrictIntegerField(min_value=1, max_value=2147483647)
    tampon_minutes = StrictIntegerField(min_value=0, max_value=2147483647, required=False)

    class Meta:
        model = LigneTrituration
        fields = ["nom", "capacite_kg_h", "tampon_minutes", "active"]


class LineCreateSerializer(LineInputSerializer):
    class Meta(LineInputSerializer.Meta):
        fields = ["nom", "capacite_kg_h", "tampon_minutes"]


class OpeningSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlageOuverture
        fields = ["id", "huilerie_id", "debut", "fin", "statut", "motif", "active"]
        read_only_fields = fields


class OpeningInputSerializer(StrictInputMixin, serializers.ModelSerializer):
    debut = AwareDateTimeField()
    fin = AwareDateTimeField()

    class Meta:
        model = PlageOuverture
        fields = ["debut", "fin", "statut", "motif"]
        validators = []  # La validation de période reste dans le service, y compris pour PATCH.


class OpeningPatchSerializer(OpeningInputSerializer):
    active = serializers.BooleanField(required=False)

    class Meta(OpeningInputSerializer.Meta):
        fields = [*OpeningInputSerializer.Meta.fields, "active"]


class IncidentSerializer(serializers.ModelSerializer):
    fin_effective = serializers.DateTimeField(read_only=True)

    class Meta:
        model = Indisponibilite
        fields = ["id", "ligne_id", "debut", "fin", "fin_effective", "nature", "motif",
                  "annulee", "resolue_le", "resolution"]
        read_only_fields = fields


class IncidentInputSerializer(InputSerializer):
    debut = AwareDateTimeField()
    fin = AwareDateTimeField()
    nature = serializers.ChoiceField(choices=Indisponibilite.Nature.choices, default="panne")
    motif = serializers.CharField(max_length=255)


class MemberSerializer(serializers.ModelSerializer):
    utilisateur_nom = serializers.CharField(source="utilisateur.username", read_only=True)
    class Meta:
        model = HuilerieMembre
        fields = ["id", "utilisateur_id", "utilisateur_nom", "role_local", "active", "peut_signaler_panne"]
        read_only_fields = fields


class MemberInputSerializer(InputSerializer):
    utilisateur_id = StrictIntegerField(min_value=1, max_value=9223372036854775807)
    role_local = serializers.ChoiceField(choices=HuilerieMembre.RoleLocal.choices)
    peut_signaler_panne = serializers.BooleanField(default=False)


class OwnerInputSerializer(InputSerializer):
    proprietaire_id = StrictIntegerField(min_value=1, max_value=9223372036854775807)


class ReasonSerializer(InputSerializer):
    motif = serializers.CharField(max_length=255)


class ResolutionSerializer(InputSerializer):
    resolution = serializers.CharField(max_length=255)


class ExtendSerializer(InputSerializer):
    fin = AwareDateTimeField()

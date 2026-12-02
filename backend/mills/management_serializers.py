from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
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
        active_mill = mill.statut != Huilerie.Statut.ARCHIVEE
        editable = can_manage_mill(user, mill) and active_mill
        return {
            "gerer": editable,
            "operer": can_operate_mill(user, mill),
            # Agents habilités doivent pouvoir signaler même sans droit de gestion.
            "signaler_panne": active_mill and can_report_breakdown(user, mill),
            "gerer_membres": editable and can_manage_members(user, mill),
        }

    class Meta:
        model = Huilerie
        fields = ["id", "proprietaire_id", "nom", "adresse", "gouvernorat", "telephone", "statut",
                  "archivee_le", "longitude", "latitude", "created_at", "permissions", "photo_url"]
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


class MillPhotoInputSerializer(InputSerializer):
    photo = serializers.ImageField()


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


class AssignableAgentSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    username = serializers.CharField(read_only=True)
    deja_habilite = serializers.BooleanField(read_only=True)


class MemberInputSerializer(InputSerializer):
    utilisateur_id = StrictIntegerField(min_value=1, max_value=9223372036854775807)
    role_local = serializers.ChoiceField(choices=HuilerieMembre.RoleLocal.choices)
    peut_signaler_panne = serializers.BooleanField(default=False)


class CreateMillAgentSerializer(InputSerializer):
    username = serializers.CharField(max_length=150, validators=get_user_model()._meta.get_field("username").validators)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)
    first_name = serializers.CharField(max_length=150, allow_blank=True, required=False, default="")
    last_name = serializers.CharField(max_length=150, allow_blank=True, required=False, default="")
    phone_number = serializers.CharField(max_length=20, allow_blank=True, required=False, default="")

    def validate(self, attrs):
        validate_password(attrs["password"], get_user_model()(
            username=attrs["username"], email=attrs["email"],
            first_name=attrs.get("first_name", ""), last_name=attrs.get("last_name", ""),
        ))
        return attrs


class UpdateMillAgentSerializer(InputSerializer):
    username = serializers.CharField(
        max_length=150, required=False,
        validators=get_user_model()._meta.get_field("username").validators,
    )
    email = serializers.EmailField(max_length=254, required=False)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128, required=False, allow_blank=True)
    first_name = serializers.CharField(max_length=150, allow_blank=True, required=False)
    last_name = serializers.CharField(max_length=150, allow_blank=True, required=False)
    phone_number = serializers.CharField(max_length=20, allow_blank=True, required=False)

    def validate(self, attrs):
        password = attrs.get("password")
        if password:
            validate_password(password, get_user_model()(
                username=attrs.get("username", ""), email=attrs.get("email", ""),
                first_name=attrs.get("first_name", ""), last_name=attrs.get("last_name", ""),
            ))
        elif "password" in attrs:
            attrs.pop("password")
        return attrs


class CreatedAgentSerializer(serializers.ModelSerializer):
    class Meta:
        model = get_user_model()
        fields = ["id", "username", "email", "first_name", "last_name", "phone_number", "role"]
        read_only_fields = fields


class OwnerInputSerializer(InputSerializer):
    proprietaire_id = StrictIntegerField(min_value=1, max_value=9223372036854775807)


class ReasonSerializer(InputSerializer):
    motif = serializers.CharField(max_length=255)


class ResolutionSerializer(InputSerializer):
    resolution = serializers.CharField(max_length=255)


class ExtendSerializer(InputSerializer):
    fin = AwareDateTimeField()

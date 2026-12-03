from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from core.serializers import InputSerializer
from .permissions import is_admin


class ProfileSerializer(serializers.ModelSerializer):
    is_administrator = serializers.SerializerMethodField()
    can_access_admin = serializers.BooleanField(source="is_staff", read_only=True)

    def get_is_administrator(self, user):
        return is_admin(user)

    class Meta:
        model = get_user_model()
        fields = ["id", "username", "email", "first_name", "last_name", "phone_number",
                  "role", "preferred_language", "is_active", "is_administrator", "can_access_admin"]
        read_only_fields = fields


class ProfileInputSerializer(InputSerializer):
    email = serializers.EmailField(max_length=254, required=False)
    first_name = serializers.CharField(max_length=150, allow_blank=True, required=False)
    last_name = serializers.CharField(max_length=150, allow_blank=True, required=False)
    phone_number = serializers.CharField(max_length=20, allow_blank=True, required=False)
    preferred_language = serializers.ChoiceField(choices=["fr", "ar", "en"], required=False)


class RegistrationSerializer(ProfileInputSerializer):
    username = serializers.CharField(max_length=150, validators=get_user_model()._meta.get_field("username").validators)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)
    role = serializers.ChoiceField(choices=["agriculteur", "proprietaire"], default="agriculteur")

    def validate(self, attrs):
        validate_password(attrs["password"], get_user_model()(**{k: v for k, v in attrs.items() if k != "password"}))
        return attrs


class AdminCreateUserSerializer(InputSerializer):
    username = serializers.CharField(max_length=150, validators=get_user_model()._meta.get_field("username").validators)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)
    role = serializers.ChoiceField(choices=get_user_model().Role.choices)
    first_name = serializers.CharField(max_length=150, allow_blank=True, required=False, default="")
    last_name = serializers.CharField(max_length=150, allow_blank=True, required=False, default="")
    phone_number = serializers.CharField(max_length=20, allow_blank=True, required=False, default="")
    preferred_language = serializers.ChoiceField(choices=["fr", "ar", "en"], required=False, default="fr")

    def validate(self, attrs):
        validate_password(attrs["password"], get_user_model()(
            username=attrs["username"], email=attrs["email"],
            first_name=attrs.get("first_name", ""), last_name=attrs.get("last_name", ""),
        ))
        return attrs


class AdminUpdateUserSerializer(InputSerializer):
    username = serializers.CharField(
        max_length=150, required=False,
        validators=get_user_model()._meta.get_field("username").validators,
    )
    email = serializers.EmailField(max_length=254, required=False)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128, required=False, allow_blank=True)
    role = serializers.ChoiceField(choices=get_user_model().Role.choices, required=False)
    first_name = serializers.CharField(max_length=150, allow_blank=True, required=False)
    last_name = serializers.CharField(max_length=150, allow_blank=True, required=False)
    phone_number = serializers.CharField(max_length=20, allow_blank=True, required=False)
    preferred_language = serializers.ChoiceField(choices=["fr", "ar", "en"], required=False)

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


class LoginSerializer(InputSerializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(trim_whitespace=False, write_only=True, max_length=128)


class LoginOTPVerifySerializer(InputSerializer):
    challenge = serializers.CharField(max_length=64)
    code = serializers.CharField(max_length=12, trim_whitespace=False)


class LoginOTPResendSerializer(InputSerializer):
    challenge = serializers.CharField(max_length=64)


class PasswordSerializer(InputSerializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)

    def validate_new_password(self, value):
        validate_password(value, self.context["request"].user)
        return value


class PasswordResetRequestSerializer(InputSerializer):
    email = serializers.EmailField(max_length=254)


class PasswordResetConfirmSerializer(InputSerializer):
    uid = serializers.CharField(max_length=64)
    token = serializers.CharField(max_length=128, trim_whitespace=False, write_only=True)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)
    confirmation = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)


class ActivationRequestSerializer(InputSerializer):
    email = serializers.EmailField(max_length=254)


class ActivationConfirmSerializer(InputSerializer):
    token = serializers.CharField(max_length=2048, trim_whitespace=False, write_only=True)

"""Formulaires Django (couche Template) pour l'authentification et le profil."""

from django import forms
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _


User = get_user_model()


class LoginForm(forms.Form):
    username = forms.CharField(
        label=_("Email ou nom d'utilisateur"),
        max_length=254,
    )
    password = forms.CharField(
        label=_("Mot de passe"),
        widget=forms.PasswordInput(attrs={"autocomplete": "current-password"}),
        strip=False,
    )


class RegistrationForm(forms.Form):
    username = forms.CharField(
        label=_("Nom d'utilisateur"),
        max_length=150,
        validators=User._meta.get_field("username").validators,
    )
    email = forms.EmailField(label=_("Adresse email"), max_length=254)
    password = forms.CharField(
        label=_("Mot de passe"),
        widget=forms.PasswordInput(attrs={"autocomplete": "new-password"}),
        strip=False,
    )
    password_confirm = forms.CharField(
        label=_("Confirmation du mot de passe"),
        widget=forms.PasswordInput(attrs={"autocomplete": "new-password"}),
        strip=False,
    )
    first_name = forms.CharField(label=_("Prénom"), max_length=150, required=False)
    last_name = forms.CharField(label=_("Nom"), max_length=150, required=False)
    phone_number = forms.CharField(label=_("Téléphone"), max_length=20, required=False)
    role = forms.ChoiceField(
        label=_("Rôle"),
        choices=[
            ("agriculteur", _("Agriculteur")),
            ("proprietaire", _("Propriétaire")),
        ],
        initial="agriculteur",
    )
    preferred_language = forms.ChoiceField(
        label=_("Langue préférée"),
        choices=[("fr", "Français"), ("ar", "العربية"), ("en", "English")],
        initial="fr",
    )

    def clean(self):
        cleaned = super().clean()
        password = cleaned.get("password")
        confirm = cleaned.get("password_confirm")
        if password and confirm and password != confirm:
            self.add_error("password_confirm", _("Les mots de passe ne correspondent pas."))
        if password:
            try:
                validate_password(
                    password,
                    User(**{k: v for k, v in cleaned.items() if k not in {"password", "password_confirm"}}),
                )
            except ValidationError as exc:
                self.add_error("password", exc)
        return cleaned


class ProfileForm(forms.ModelForm):
    class Meta:
        model = User
        fields = ["email", "first_name", "last_name", "phone_number", "preferred_language"]
        labels = {
            "email": _("Adresse email"),
            "first_name": _("Prénom"),
            "last_name": _("Nom"),
            "phone_number": _("Téléphone"),
            "preferred_language": _("Langue préférée"),
        }


class PasswordChangeForm(forms.Form):
    current_password = forms.CharField(
        label=_("Mot de passe actuel"),
        widget=forms.PasswordInput,
        strip=False,
    )
    new_password = forms.CharField(
        label=_("Nouveau mot de passe"),
        widget=forms.PasswordInput,
        strip=False,
    )
    new_password_confirm = forms.CharField(
        label=_("Confirmation"),
        widget=forms.PasswordInput,
        strip=False,
    )

    def __init__(self, user, *args, **kwargs):
        self.user = user
        super().__init__(*args, **kwargs)

    def clean_current_password(self):
        value = self.cleaned_data["current_password"]
        if not self.user.check_password(value):
            raise ValidationError(_("Mot de passe actuel incorrect."), code="invalid_credentials")
        return value

    def clean(self):
        cleaned = super().clean()
        new_password = cleaned.get("new_password")
        confirm = cleaned.get("new_password_confirm")
        if new_password and confirm and new_password != confirm:
            self.add_error("new_password_confirm", _("Les mots de passe ne correspondent pas."))
        if new_password:
            try:
                validate_password(new_password, self.user)
            except ValidationError as exc:
                self.add_error("new_password", exc)
        return cleaned

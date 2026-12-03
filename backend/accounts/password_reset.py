"""Réinitialisation anonyme via les jetons signés, temporaires et à usage unique de Django."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.forms import PasswordResetForm, SetPasswordForm
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import translation
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from django.utils.translation import gettext as _

from core.validation import error


def request_password_reset(email):
    form = PasswordResetForm({"email": email})
    if form.is_valid():
        # Le fragment ne part ni dans les requêtes HTTP ni dans le Referer.
        form.save(
            domain_override=settings.ZITOUNET_FRONTEND_URL.split("://", 1)[1],
            from_email=settings.DEFAULT_FROM_EMAIL,
            subject_template_name="accounts/password_reset_subject.txt",
            email_template_name="accounts/password_reset_email.txt",
            html_email_template_name="accounts/password_reset_email.html",
            extra_email_context={
                "reset_base_url": settings.ZITOUNET_FRONTEND_URL + "/reinitialiser-mot-de-passe",
                "language": translation.get_language() if translation.get_language() in {"fr", "ar", "en"} else "fr",
                "subject": _("ZitouNet — Réinitialisation de votre mot de passe"),
                "action": _("Réinitialiser mon mot de passe"),
                "introduction": _("Vous avez demandé à réinitialiser votre mot de passe ZitouNet. Ouvrez ce lien pour choisir un nouveau mot de passe :"),
                "expiry": _("Ce lien est temporaire et ne peut être utilisé qu'une seule fois."),
                "ignore": _("Si vous n'avez pas demandé cette réinitialisation, ignorez cet email."),
            },
        )
    # Même réponse pour un email inconnu, un compte inactif ou sans mot de passe utilisable.
    return {
        "message": _("Si un compte actif correspond à cette adresse, un lien de réinitialisation sera envoyé."),
        "delivery": "console" if settings.EMAIL_BACKEND == "django.core.mail.backends.console.EmailBackend" else "email",
    }


@transaction.atomic
def confirm_password_reset(*, uid, token, new_password, confirmation):
    user = None
    try:
        user_id = force_str(urlsafe_base64_decode(uid))
        user = get_user_model().objects.select_for_update().get(pk=user_id, is_active=True)
    except (ValueError, TypeError, OverflowError, UnicodeDecodeError, get_user_model().DoesNotExist):
        pass
    if user is None or not user.has_usable_password() or not default_token_generator.check_token(user, token):
        error("invalid_reset_link", _("Ce lien de réinitialisation est invalide ou a expiré. Demandez un nouveau lien."))
    form = SetPasswordForm(user, {"new_password1": new_password, "new_password2": confirmation})
    if not form.is_valid():
        raise ValidationError({key: list(values) for key, values in form.errors.items()})
    form.save()
    if user.must_change_password:
        user.must_change_password = False
        user.save(update_fields=["must_change_password"])
    # Le hash change : les anciennes sessions et les anciens jetons deviennent invalides.
    return {"message": _("Votre mot de passe a été réinitialisé. Connectez-vous avec le nouveau mot de passe.")}

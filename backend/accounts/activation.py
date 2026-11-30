"""Signed, expiring account activation with single-use semantics."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from django.db import transaction
from django.template.loader import render_to_string
from django.utils import translation
from django.utils.http import urlencode
from django.utils.translation import gettext as _

from core.email import send_after_commit, send_email
from core.validation import error


SALT = "accounts.email-activation.v1"
GENERIC_REQUEST_MESSAGE = _(
    "Si cette adresse correspond à un compte en attente, un lien d’activation sera envoyé."
)


def activation_token(user):
    return signing.dumps({"uid": str(user.pk), "email": user.email}, salt=SALT, compress=True)


def plan_activation_email(user, language="fr"):
    language = language if language in {"fr", "en", "ar"} else "fr"
    token = activation_token(user)
    link = f"{settings.ZITOUNET_FRONTEND_URL}/activation-compte#{urlencode({'token': token, 'lang': language})}"

    def deliver():
        with translation.override(language):
            context = {
                "activation_url": link,
                "expiry_hours": max(1, settings.ACCOUNT_ACTIVATION_TIMEOUT // 3600),
            }
            send_email(
                subject=_("Activez votre compte ZitouNet"),
                text_body=render_to_string("accounts/activation_email.txt", context),
                html_body=render_to_string("accounts/activation_email.html", context),
                recipient=user.email,
            )

    send_after_commit(deliver)


@transaction.atomic
def request_activation(email, language="fr"):
    normalized = email.strip().lower()
    user = get_user_model().objects.select_for_update().filter(
        email__iexact=normalized, is_active=False,
    ).first()
    if user is not None:
        plan_activation_email(user, language)
    return {"message": GENERIC_REQUEST_MESSAGE}


@transaction.atomic
def activate_account(token):
    try:
        payload = signing.loads(token, salt=SALT, max_age=settings.ACCOUNT_ACTIVATION_TIMEOUT)
        if not isinstance(payload, dict) or set(payload) != {"uid", "email"}:
            raise signing.BadSignature("invalid activation payload")
        user = get_user_model().objects.select_for_update().get(pk=payload["uid"], is_active=False)
        if not payload["email"] or user.email.casefold() != payload["email"].casefold():
            raise signing.BadSignature("activation address changed")
    except (signing.BadSignature, signing.SignatureExpired, KeyError, TypeError, ValueError,
            OverflowError, get_user_model().DoesNotExist):
        error("invalid_activation_link", _("Ce lien d’activation est invalide, expiré ou déjà utilisé."))

    user.is_active = True
    user.save(update_fields=["is_active"])
    return {"message": _("Votre compte est activé. Vous pouvez maintenant vous connecter.")}

"""Connexion en deux étapes : mot de passe puis code OTP envoyé par email."""

from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import login
from django.db import transaction
from django.template.loader import render_to_string
from django.utils import timezone, translation
from django.utils.translation import gettext as _

from core.email import send_after_commit, send_email
from core.validation import error

from .models import LoginOTPChallenge


def _hash_code(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    if not local or not domain:
        return "***"
    if len(local) <= 2:
        masked = f"{local[0]}*"
    else:
        masked = f"{local[0]}***{local[-1]}"
    return f"{masked}@{domain}"


def _issue_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def _send_otp_email(user, code: str) -> None:
    language = user.preferred_language if user.preferred_language in {"fr", "ar", "en"} else "fr"
    minutes = max(1, int(getattr(settings, "LOGIN_OTP_TIMEOUT", 600) // 60))

    def deliver():
        with translation.override(language):
            context = {
                "code": code,
                "minutes": minutes,
                "username": user.get_username(),
                "subject": str(_("Votre code de connexion ZitouNet")),
                "intro": str(_("Utilisez ce code pour finaliser votre connexion.")),
                "expiry": str(_("Ce code expire dans %(minutes)s minutes.")) % {"minutes": minutes},
                "ignore": str(_("Si vous n’êtes pas à l’origine de cette connexion, ignorez cet email.")),
                "language": language,
            }
            send_email(
                subject=context["subject"],
                text_body=render_to_string("accounts/otp_email.txt", context),
                html_body=render_to_string("accounts/otp_email.html", context),
                recipient=user.email,
            )

    send_after_commit(deliver)


def start_login_otp(*, request, user) -> dict:
    """Crée un défi OTP après validation du mot de passe (sans ouvrir la session)."""
    if not user.email:
        error("otp_unavailable", _("Aucun email n’est associé à ce compte pour envoyer un code."))
    timeout = int(getattr(settings, "LOGIN_OTP_TIMEOUT", 600))
    now = timezone.now()
    LoginOTPChallenge.objects.filter(user=user, consumed_at__isnull=True).update(consumed_at=now)
    code = _issue_code()
    challenge = LoginOTPChallenge.objects.create(
        token=secrets.token_urlsafe(32),
        user=user,
        code_hash=_hash_code(code),
        expires_at=now + timedelta(seconds=timeout),
    )
    _send_otp_email(user, code)
    return {
        "otpRequired": True,
        "challenge": challenge.token,
        "emailHint": mask_email(user.email),
        "expiresIn": timeout,
        "delivery": "console" if settings.EMAIL_BACKEND.endswith("console.EmailBackend") else "email",
        "message": _("Un code à 6 chiffres a été envoyé par email."),
    }


def _get_open_challenge(token: str) -> LoginOTPChallenge:
    try:
        challenge = LoginOTPChallenge.objects.select_related("user").get(token=token)
    except LoginOTPChallenge.DoesNotExist:
        error("otp_invalid", _("Code invalide ou expiré. Recommencez la connexion."))
    if challenge.consumed_at is not None or challenge.expires_at <= timezone.now():
        error("otp_invalid", _("Code invalide ou expiré. Recommencez la connexion."))
    max_attempts = int(getattr(settings, "LOGIN_OTP_MAX_ATTEMPTS", 5))
    if challenge.attempts >= max_attempts:
        challenge.consumed_at = timezone.now()
        challenge.save(update_fields=["consumed_at"])
        error("otp_locked", _("Trop de tentatives. Recommencez la connexion."))
    return challenge


def verify_login_otp(*, request, challenge_token: str, code: str) -> object:
    """Vérifie le code et ouvre la session Django."""
    normalized = (code or "").strip().replace(" ", "")
    if not normalized.isdigit() or len(normalized) != 6:
        error("otp_invalid", _("Saisissez le code à 6 chiffres reçu par email."))

    # Persister les tentatives même si on lève ensuite une ValidationError
    # (un raise dans atomic() annulerait sinon le compteur).
    failure = None
    user = None
    with transaction.atomic():
        challenge = (
            LoginOTPChallenge.objects.select_for_update()
            .select_related("user")
            .filter(token=challenge_token)
            .first()
        )
        if challenge is None:
            failure = ("otp_invalid", _("Code invalide ou expiré. Recommencez la connexion."))
        elif challenge.consumed_at is not None or challenge.expires_at <= timezone.now():
            failure = ("otp_invalid", _("Code invalide ou expiré. Recommencez la connexion."))
        else:
            max_attempts = int(getattr(settings, "LOGIN_OTP_MAX_ATTEMPTS", 5))
            if challenge.attempts >= max_attempts:
                challenge.consumed_at = timezone.now()
                challenge.save(update_fields=["consumed_at"])
                failure = ("otp_locked", _("Trop de tentatives. Recommencez la connexion."))
            else:
                challenge.attempts += 1
                if not secrets.compare_digest(challenge.code_hash, _hash_code(normalized)):
                    remaining = max_attempts - challenge.attempts
                    if remaining <= 0:
                        challenge.consumed_at = timezone.now()
                        challenge.save(update_fields=["attempts", "consumed_at"])
                        failure = ("otp_locked", _("Trop de tentatives. Recommencez la connexion."))
                    else:
                        challenge.save(update_fields=["attempts"])
                        failure = (
                            "otp_invalid",
                            _("Code incorrect. Il vous reste %(count)s tentative(s).") % {
                                "count": remaining,
                            },
                        )
                elif not challenge.user.is_active:
                    challenge.save(update_fields=["attempts"])
                    failure = ("invalid_credentials", _("Identifiants invalides ou compte inactif."))
                else:
                    challenge.consumed_at = timezone.now()
                    challenge.save(update_fields=["attempts", "consumed_at"])
                    user = challenge.user

    if failure is not None:
        error(failure[0], failure[1])
    login(request, user, backend="accounts.backends.EmailOrUsernameBackend")
    request.user = user
    return user


def resend_login_otp(*, challenge_token: str) -> dict:
    challenge = _get_open_challenge(challenge_token)
    timeout = int(getattr(settings, "LOGIN_OTP_TIMEOUT", 600))
    code = _issue_code()
    challenge.code_hash = _hash_code(code)
    challenge.expires_at = timezone.now() + timedelta(seconds=timeout)
    challenge.attempts = 0
    challenge.save(update_fields=["code_hash", "expires_at", "attempts"])
    _send_otp_email(challenge.user, code)
    return {
        "otpRequired": True,
        "challenge": challenge.token,
        "emailHint": mask_email(challenge.user.email),
        "expiresIn": timeout,
        "delivery": "console" if settings.EMAIL_BACKEND.endswith("console.EmailBackend") else "email",
        "message": _("Un nouveau code a été envoyé par email."),
    }

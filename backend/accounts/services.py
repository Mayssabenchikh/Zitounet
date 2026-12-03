from contextlib import contextmanager
import secrets
import string

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.template.loader import render_to_string
from django.utils import translation
from django.utils.translation import gettext as _

from core.email import send_after_commit, send_email
from core.validation import error


@contextmanager
def unique_account():
    try:
        with transaction.atomic():
            yield
    except IntegrityError as exc:
        if getattr(exc.__cause__, "sqlstate", None) == "23505":
            error("account_conflict", _("Ce nom d'utilisateur ou cette adresse email est déjà utilisé."))
        raise


def _email_available(email, exclude=None):
    email = email.strip().lower()
    if get_user_model().objects.filter(email__iexact=email).exclude(pk=exclude).exists():
        error("account_conflict", _("Ce nom d'utilisateur ou cette adresse email est déjà utilisé."))
    return email


def register_account(**data):
    with unique_account():
        data["email"] = _email_available(data["email"])
        return get_user_model().objects.create_user(**data)


def _require_admin(auteur):
    from .permissions import is_admin

    if not is_admin(auteur) or not auteur.is_active:
        error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
    return auteur


def generate_temporary_password(user=None):
    alphabet = string.ascii_letters + string.digits + "!@#$%&*"
    for _ in range(24):
        password = "".join(secrets.choice(alphabet) for _ in range(14))
        try:
            validate_password(password, user)
            return password
        except ValidationError:
            continue
    return secrets.token_urlsafe(18)


def plan_temporary_password_email(user, password):
    language = user.preferred_language if user.preferred_language in {"fr", "ar", "en"} else "fr"
    login_url = f"{settings.ZITOUNET_FRONTEND_URL}/connexion"

    def deliver():
        with translation.override(language):
            context = {
                "username": user.get_username(),
                "temporary_password": password,
                "login_url": login_url,
            }
            send_email(
                subject=_("ZitouNet — Votre compte et mot de passe temporaire"),
                text_body=render_to_string("accounts/temporary_password_email.txt", context),
                html_body=render_to_string("accounts/temporary_password_email.html", context),
                recipient=user.email,
            )

    send_after_commit(deliver)


def create_user_as_admin(*, auteur, username, email, role, first_name="", last_name="",
                        phone_number="", preferred_language="fr"):
    """L’administrateur crée un compte actif ; le mot de passe est généré et envoyé par email."""
    _require_admin(auteur)
    draft = get_user_model()(
        username=username.strip(),
        email=email,
        first_name=(first_name or "").strip(),
        last_name=(last_name or "").strip(),
    )
    password = generate_temporary_password(draft)
    user = register_account(
        username=username.strip(),
        email=email,
        password=password,
        role=role,
        first_name=(first_name or "").strip(),
        last_name=(last_name or "").strip(),
        phone_number=(phone_number or "").strip(),
        preferred_language=preferred_language or "fr",
        is_active=True,
        must_change_password=True,
    )
    plan_temporary_password_email(user, password)
    return user


def _managed_user(*, auteur, user_id, active=None):
    _require_admin(auteur)
    filters = {"pk": user_id}
    if active is not None:
        filters["is_active"] = active
    try:
        return get_user_model().objects.select_for_update().get(**filters)
    except get_user_model().DoesNotExist:
        error("user_not_found", _("Utilisateur introuvable."))


def get_user_as_admin(*, auteur, user_id):
    _require_admin(auteur)
    try:
        return get_user_model().objects.get(pk=user_id)
    except get_user_model().DoesNotExist:
        error("user_not_found", _("Utilisateur introuvable."))


def update_user_as_admin(*, auteur, user_id, **changes):
    allowed = {"username", "email", "first_name", "last_name", "phone_number", "password", "role", "preferred_language"}
    unknown = set(changes) - allowed
    if unknown:
        error("invalid_fields", _("Champs non autorisés."))
    with unique_account():
        with transaction.atomic():
            target = _managed_user(auteur=auteur, user_id=user_id)
            if target.pk == auteur.pk and changes.get("role") and changes["role"] != target.role:
                error("invalid_self_role", _("Vous ne pouvez pas modifier votre propre rôle."))
            updates = []
            if "username" in changes:
                target.username = changes["username"].strip()
                updates.append("username")
            if "email" in changes:
                target.email = _email_available(changes["email"], target.pk)
                updates.append("email")
            if "first_name" in changes:
                target.first_name = (changes["first_name"] or "").strip()
                updates.append("first_name")
            if "last_name" in changes:
                target.last_name = (changes["last_name"] or "").strip()
                updates.append("last_name")
            if "phone_number" in changes:
                target.phone_number = (changes["phone_number"] or "").strip()
                updates.append("phone_number")
            if "role" in changes:
                target.role = changes["role"]
                updates.append("role")
            if "preferred_language" in changes:
                target.preferred_language = changes["preferred_language"]
                updates.append("preferred_language")
            if changes.get("password"):
                validate_password(changes["password"], target)
                target.set_password(changes["password"])
                target.must_change_password = True
                updates.extend(["password", "must_change_password"])
            if updates:
                target.save(update_fields=list(dict.fromkeys(updates)))
            return target


def deactivate_user_as_admin(*, auteur, user_id):
    with transaction.atomic():
        target = _managed_user(auteur=auteur, user_id=user_id, active=True)
        if target.pk == auteur.pk:
            error("invalid_self_action", _("Vous ne pouvez pas désactiver votre propre compte."))
        target.is_active = False
        target.save(update_fields=["is_active"])
        return target


def reactivate_user_as_admin(*, auteur, user_id):
    with transaction.atomic():
        target = _managed_user(auteur=auteur, user_id=user_id, active=False)
        target.is_active = True
        target.save(update_fields=["is_active"])
        return target


def delete_user_as_admin(*, auteur, user_id):
    with transaction.atomic():
        target = _managed_user(auteur=auteur, user_id=user_id)
        if target.pk == auteur.pk:
            error("invalid_self_action", _("Vous ne pouvez pas supprimer votre propre compte."))
        target.delete()


def update_profile(user, **data):
    with unique_account():
        user = get_user_model().objects.select_for_update().get(pk=user.pk, is_active=True)
        if "email" in data:
            data["email"] = _email_available(data["email"], user.pk)
        for field, value in data.items():
            setattr(user, field, value)
        user.save(update_fields=list(data) or ["preferred_language"])
        return user

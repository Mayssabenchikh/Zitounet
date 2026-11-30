from contextlib import contextmanager

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.utils.translation import gettext as _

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


def update_profile(user, **data):
    with unique_account():
        user = get_user_model().objects.select_for_update().get(pk=user.pk, is_active=True)
        if "email" in data:
            data["email"] = _email_available(data["email"], user.pk)
        for field, value in data.items():
            setattr(user, field, value)
        user.save(update_fields=list(data) or ["preferred_language"])
        return user

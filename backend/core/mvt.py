"""Helpers partagés pour la couche présentation MVT (formulaires HTML)."""

from django.core.exceptions import ValidationError
from django.utils import timezone


def make_aware_local(value):
    """Convertit une datetime naive du formulaire en datetime aware (fuseau Django)."""
    if value is None:
        return value
    if timezone.is_naive(value):
        return timezone.make_aware(value, timezone.get_current_timezone())
    return value


def apply_service_error(form, exc):
    """Mappe une ValidationError métier vers les erreurs d'un formulaire Django."""
    if not isinstance(exc, ValidationError):
        raise exc
    if hasattr(exc, "message_dict"):
        for field, messages in exc.message_dict.items():
            for message in messages:
                if field in form.fields:
                    form.add_error(field, message)
                else:
                    form.add_error(None, message)
        return
    for message in exc.messages:
        form.add_error(None, message)

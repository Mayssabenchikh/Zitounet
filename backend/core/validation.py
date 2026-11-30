from django.core.exceptions import ValidationError
from django.utils.translation import gettext as _


def error(code, message):
    raise ValidationError(message, code=code)


def identifier(value):
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        error("invalid_identifier", _("Identifiant invalide."))
    try:
        number = int(value)
    except ValueError:
        error("invalid_identifier", _("Identifiant invalide."))
    if not 0 < number <= 9223372036854775807:
        error("invalid_identifier", _("Identifiant invalide."))
    return number

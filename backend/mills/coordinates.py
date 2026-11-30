"""Validation GPS indépendante des bibliothèques géographiques système."""

import math
from decimal import Decimal

from django.utils.translation import gettext as _

from core.validation import error


def _number(value, code, message):
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        error(code, message)
    try:
        number = float(value)
    except (ValueError, TypeError, OverflowError):
        error(code, message)
    if not math.isfinite(number):
        error(code, message)
    return number


def valider_coordonnees(*, longitude, latitude):
    """Renvoie (longitude, latitude), soit (x, y) pour un Point WGS84."""
    message = _("Coordonnées GPS invalides : longitude de -180 à 180, latitude de -90 à 90.")
    lon = _number(longitude, "invalid_coordinates", message)
    lat = _number(latitude, "invalid_coordinates", message)
    if not -180 <= lon <= 180 or not -90 <= lat <= 90:
        error("invalid_coordinates", message)
    return lon, lat


def valider_rayon(rayon_km):
    radius = _number(
        rayon_km, "invalid_radius", _("Le rayon doit être supérieur à 0 et inférieur ou égal à 500 km."),
    )
    if not 0 < radius <= 500:
        error("invalid_radius", _("Le rayon doit être supérieur à 0 et inférieur ou égal à 500 km."))
    return radius

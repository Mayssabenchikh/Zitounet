"""Validation GPS indépendante des bibliothèques géographiques système.

ZitouNet couvre uniquement la Tunisie : les bornes WGS84 ci-dessous suivent
l’emprise terrestre usuelle (Natural Earth / sources nationales), arrondie
avec une petite marge côtière.
"""

import math
from decimal import Decimal

from django.utils.translation import gettext as _

from core.validation import error


# Emprise Tunisie (WGS84) — latitude sud→nord, longitude ouest→est.
MIN_LATITUDE = 30.23
MAX_LATITUDE = 37.35
MIN_LONGITUDE = 7.48
MAX_LONGITUDE = 11.60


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
    """Renvoie (longitude, latitude), soit (x, y) pour un Point WGS84 en Tunisie."""
    message = _(
        "Coordonnées hors Tunisie : longitude de %(min_lon)s à %(max_lon)s, "
        "latitude de %(min_lat)s à %(max_lat)s."
    ) % {
        "min_lon": MIN_LONGITUDE,
        "max_lon": MAX_LONGITUDE,
        "min_lat": MIN_LATITUDE,
        "max_lat": MAX_LATITUDE,
    }
    lon = _number(longitude, "invalid_coordinates", message)
    lat = _number(latitude, "invalid_coordinates", message)
    if not MIN_LONGITUDE <= lon <= MAX_LONGITUDE or not MIN_LATITUDE <= lat <= MAX_LATITUDE:
        error("invalid_coordinates", message)
    return lon, lat


def valider_rayon(rayon_km):
    radius = _number(
        rayon_km, "invalid_radius", _("Le rayon doit être supérieur à 0 et inférieur ou égal à 500 km."),
    )
    if not 0 < radius <= 500:
        error("invalid_radius", _("Le rayon doit être supérieur à 0 et inférieur ou égal à 500 km."))
    return radius

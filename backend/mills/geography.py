"""Services de localisation et recherche PostGIS, en longitude/latitude WGS84."""

from django.db import transaction
from django.db.models import Count, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.utils.translation import gettext as _

from accounts.permissions import active_user, can_manage_mill, is_admin
from core.validation import error
from .coordinates import valider_coordonnees, valider_rayon
from .locking import lock_mill
from .models import Huilerie, HuilerieMembre


def point_gps(*, longitude, latitude):
    from django.contrib.gis.geos import Point

    lon, lat = valider_coordonnees(longitude=longitude, latitude=latitude)
    return Point(lon, lat, srid=4326)


def definir_localisation(*, auteur, huilerie_id, longitude, latitude):
    actor = active_user(auteur)
    point = point_gps(longitude=longitude, latitude=latitude)
    with transaction.atomic():
        mill = lock_mill(huilerie_id)
        if not can_manage_mill(actor, mill):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        mill.position = point
        mill.save(update_fields=["position"])
        return mill


def rechercher_huileries(*, gouvernorat=None, longitude=None, latitude=None,
                         rayon_km=50, uniquement_actives=True, auteur=None):
    """QuerySet trié par distance si un point est fourni, sinon par nom/id.

    Les huileries sans position restent consultables sans filtre géographique.
    Les huileries non actives ne sont accessibles qu'à leur gestion autorisée.
    La position de recherche n'est enregistrée sur aucun modèle.
    """
    if type(uniquement_actives) is not bool:
        error("invalid_boolean", _("Une valeur booléenne est requise."))
    queryset = Huilerie.objects.all()
    if uniquement_actives:
        queryset = queryset.filter(statut=Huilerie.Statut.ACTIVE)
    else:
        actor = active_user(auteur)
        if not is_admin(actor):
            managed = HuilerieMembre.objects.filter(
                utilisateur=actor, active=True, role_local="gestionnaire",
            ).values("huilerie_id")
            queryset = queryset.filter(Q(proprietaire=actor) | Q(pk__in=managed))
    if gouvernorat is not None:
        if not isinstance(gouvernorat, str) or not gouvernorat.strip() or len(gouvernorat.strip()) > 100:
            error("invalid_governorate", _("Gouvernorat invalide."))
        queryset = queryset.filter(gouvernorat__iexact=gouvernorat.strip())
    queryset = queryset.annotate(
        capacite_totale_kg_h=Coalesce(
            Sum("lignes__capacite_kg_h", filter=Q(lignes__active=True)), Value(0),
        ),
        nombre_lignes_actives=Count("lignes", filter=Q(lignes__active=True)),
    )
    if longitude is None and latitude is None:
        return queryset.order_by("nom", "pk")
    if longitude is None or latitude is None:
        error("incomplete_coordinates", _("La longitude et la latitude doivent être fournies ensemble."))

    from django.contrib.gis.db.models.functions import Distance
    from django.contrib.gis.measure import D

    origin = point_gps(longitude=longitude, latitude=latitude)
    radius = valider_rayon(rayon_km)
    return queryset.filter(
        position__isnull=False, position__dwithin=(origin, D(km=radius)),
    ).annotate(distance=Distance("position", origin)).order_by("distance", "pk")

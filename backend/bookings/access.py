from django.db.models import Q

from accounts.permissions import is_admin
from mills.access import operational_mills
from .models import Reservation


def visible_bookings(user):
    bookings = Reservation.objects.select_related(
        "ligne__huilerie", "type_olive", "rapport_recolte",
    )
    if is_admin(user):
        return bookings
    return bookings.filter(Q(agriculteur=user) | Q(ligne__huilerie__in=operational_mills(user)))

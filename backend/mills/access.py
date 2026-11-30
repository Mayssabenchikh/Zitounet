"""Périmètres de lecture ; les écritures revérifient leurs permissions en service."""

from django.db.models import Q

from accounts.permissions import is_admin
from .models import Huilerie


def operational_mills(user):
    mills = Huilerie.objects.all()
    if is_admin(user):
        return mills
    return mills.filter(Q(proprietaire=user) | Q(membres__utilisateur=user, membres__active=True)).distinct()

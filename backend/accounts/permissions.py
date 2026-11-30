"""Permissions métier partagées ; les décisions portent sur l'appartenance locale."""

from django.contrib.auth import get_user_model
from django.utils.translation import gettext as _

from core.validation import error
from mills.models import HuilerieMembre


def active_user(user):
    if not getattr(user, "is_authenticated", False) or not getattr(user, "pk", None):
        error("authentication_required", _("Utilisateur non authentifié."))
    try:
        return get_user_model().objects.get(pk=user.pk, is_active=True)
    except get_user_model().DoesNotExist:
        error("inactive_user", _("Ce compte utilisateur est inactif ou introuvable."))


def is_admin(user):
    return user.is_superuser or user.role == "admin"


def can_manage_members(user, mill):
    return is_admin(user) or mill.proprietaire_id == user.pk


def can_manage_mill(user, mill):
    return can_manage_members(user, mill) or HuilerieMembre.objects.filter(
        huilerie=mill, utilisateur=user, role_local="gestionnaire", active=True,
    ).exists()


def can_operate_mill(user, mill):
    return can_manage_mill(user, mill) or HuilerieMembre.objects.filter(
        huilerie=mill, utilisateur=user, role_local="agent", active=True,
    ).exists()


def can_report_breakdown(user, mill):
    return can_manage_mill(user, mill) or HuilerieMembre.objects.filter(
        huilerie=mill, utilisateur=user, role_local="agent", active=True,
        peut_signaler_panne=True,
    ).exists()

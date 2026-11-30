from django.db import models
from django.utils.translation import gettext_lazy as _


class OrigineDonnees(models.TextChoices):
    NON_VERIFIEE = "non_verifiee", _("Origine non vérifiée")
    REELLE = "reelle", _("Données réelles validées")
    FICTIVE = "fictive", _("Données fictives")

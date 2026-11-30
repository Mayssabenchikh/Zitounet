import uuid

from django.conf import settings
from django.db import models
from django.utils.translation import gettext_lazy as _


class EvaluationDuree(models.Model):
    """Rapport reproductible ; aucun rapport ne constitue une activation du modèle."""

    class Source(models.TextChoices):
        REELLE = "reelle", _("Données réelles validées")
        SIMULATION = "simulation", _("Données fictives")

    class Statut(models.TextChoices):
        INSUFFISANT = "insuffisant", _("Historique insuffisant")
        EVALUE = "evalue", _("Modèle expérimental évalué")

    version = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    source = models.CharField(max_length=16, choices=Source.choices)
    statut = models.CharField(max_length=16, choices=Statut.choices)
    algorithme = models.CharField(max_length=40, default="ridge-v1")
    rapport = models.JSONField(default=dict)
    artefact = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created_at", "-pk"]


class QualificationOperation(models.Model):
    """Journal conservé à chaque décision de qualification par un administrateur."""

    operation = models.ForeignKey("bookings.OperationTrituration", on_delete=models.PROTECT,
                                  related_name="qualifications")
    auteur = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    ancienne_origine = models.CharField(max_length=16)
    nouvelle_origine = models.CharField(max_length=16)
    motif = models.TextField()

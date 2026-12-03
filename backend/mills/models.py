from decimal import Decimal

from django.contrib.gis.db import models
from django.utils.translation import gettext_lazy as _
from django.conf import settings
from django.db.models import Q
from core.choices import OrigineDonnees

# Référence marché Tunisie 2026/2027 (indicatif, ajustable par huilerie).
TARIF_TRITURATION_DEFAUT_TND_KG = Decimal("0.180")


class TypeOlive(models.Model):
    """Variétés tunisiennes de référence (seed) ; rendement national par défaut."""

    code = models.SlugField(max_length=40, unique=True)
    nom_fr = models.CharField(max_length=80)
    nom_ar = models.CharField(max_length=80, blank=True)
    nom_en = models.CharField(max_length=80, blank=True)
    rendement_huile_pct = models.DecimalField(
        max_digits=5, decimal_places=2,
        help_text=_("Rendement huile indicatif national (% du poids d’olives)."),
    )
    actif = models.BooleanField(default=True)
    ordre = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["ordre", "nom_fr", "pk"]
        constraints = [
            models.CheckConstraint(
                condition=Q(rendement_huile_pct__gt=0) & Q(rendement_huile_pct__lt=100),
                name="type_olive_rendement_pct_valide",
            ),
        ]

    def __str__(self):
        return self.nom_fr

    def label(self, language="fr"):
        mapping = {"fr": self.nom_fr, "ar": self.nom_ar or self.nom_fr, "en": self.nom_en or self.nom_fr}
        return mapping.get((language or "fr")[:2], self.nom_fr)


class Huilerie(models.Model):

    origine_donnees = models.CharField(max_length=16, choices=OrigineDonnees.choices,
                                      default=OrigineDonnees.NON_VERIFIEE)

    position = models.PointField(srid=4326, geography=True, null=True, blank=True)

    class Statut(models.TextChoices):
        BROUILLON = "brouillon", _("Brouillon")
        ACTIVE = "active", _("Active")
        SUSPENDUE = "suspendue", _("Suspendue")
        ARCHIVEE = "archivee", _("Archivée")

    proprietaire = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="huileries"
    )

    nom = models.CharField(max_length=150)

    adresse = models.CharField(max_length=255)

    gouvernorat = models.CharField(max_length=100)

    telephone = models.CharField(
        max_length=20,
        blank=True
    )

    photo = models.ImageField(
        upload_to="huileries/%Y/%m/",
        blank=True,
        null=True,
    )

    statut = models.CharField(
        max_length=20,
        choices=Statut.choices,
        default=Statut.BROUILLON
    )

    archivee_le = models.DateTimeField(null=True, blank=True)

    tarif_trituration_tnd_kg = models.DecimalField(
        max_digits=8, decimal_places=3,
        default=TARIF_TRITURATION_DEFAUT_TND_KG,
        help_text=_("Tarif de trituration en TND par kg d’olives (indicatif marché Tunisie)."),
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(Q(statut="archivee", archivee_le__isnull=False)
                           | (~Q(statut="archivee") & Q(archivee_le__isnull=True))),
                name="mill_archive_timestamp_matches_status",
            ),
            models.CheckConstraint(
                condition=Q(tarif_trituration_tnd_kg__gt=0),
                name="mill_tarif_trituration_positive",
            ),
        ]

    def __str__(self):
        return self.nom


class HuilerieTypeOlive(models.Model):
    """Override du rendement huile pour une variété dans une huilerie donnée."""

    huilerie = models.ForeignKey(Huilerie, on_delete=models.CASCADE, related_name="rendements_olive")
    type_olive = models.ForeignKey(TypeOlive, on_delete=models.PROTECT, related_name="overrides_huilerie")
    rendement_huile_pct = models.DecimalField(max_digits=5, decimal_places=2)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["huilerie", "type_olive"], name="unique_huilerie_type_olive"),
            models.CheckConstraint(
                condition=Q(rendement_huile_pct__gt=0) & Q(rendement_huile_pct__lt=100),
                name="huilerie_type_olive_rendement_pct_valide",
            ),
        ]

    def __str__(self):
        return f"{self.huilerie_id}:{self.type_olive.code}={self.rendement_huile_pct}%"


class HuilerieMembre(models.Model):

    active = models.BooleanField(default=True)
    peut_signaler_panne = models.BooleanField(default=False)

    class RoleLocal(models.TextChoices):
        GESTIONNAIRE = "gestionnaire", _("Gestionnaire")
        AGENT = "agent", _("Agent")

    huilerie = models.ForeignKey(
        Huilerie,
        on_delete=models.CASCADE,
        related_name="membres"
    )

    utilisateur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="adhesions_huileries"
    )

    role_local = models.CharField(
        max_length=20,
        choices=RoleLocal.choices
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["huilerie", "utilisateur"],
                name="unique_membre_huilerie"
            )
        ]

    def __str__(self):
        return f"{self.utilisateur} - {self.huilerie}"


class LigneTrituration(models.Model):

    huilerie = models.ForeignKey(
        Huilerie,
        on_delete=models.CASCADE,
        related_name="lignes"
    )

    nom = models.CharField(max_length=100)

    capacite_kg_h = models.PositiveIntegerField()

    tampon_minutes = models.PositiveIntegerField(
        default=15
    )

    active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(capacite_kg_h__gt=0),
                name="capacite_ligne_positive"
            )
        ]

    def __str__(self):
        return f"{self.huilerie.nom} - {self.nom}"
class PlageOuverture(models.Model):

    active = models.BooleanField(default=True)
    motif = models.CharField(max_length=255, blank=True)

    class Statut(models.TextChoices):
        OUVERTE = "ouverte", _("Ouverte")
        FERMEE = "fermee", _("Fermée")

    huilerie = models.ForeignKey(
        Huilerie,
        on_delete=models.CASCADE,
        related_name="plages_ouverture"
    )

    debut = models.DateTimeField()

    fin = models.DateTimeField()

    statut = models.CharField(
        max_length=20,
        choices=Statut.choices,
        default=Statut.OUVERTE
    )

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(debut__lt=models.F("fin")),
                name="plage_debut_avant_fin"
            )
        ]

        indexes = [
            models.Index(
                fields=["huilerie", "debut", "fin"]
            )
        ]

    def __str__(self):
        return f"{self.huilerie.nom} : {self.debut} - {self.fin}"


class IndisponibiliteQuerySet(models.QuerySet):

    def chevauchant(self, debut, fin):
        return self.filter(
            annulee=False, debut__lt=fin, fin__gt=debut,
        ).filter(Q(resolue_le__isnull=True) | Q(resolue_le__gt=debut))

    def a_linstant(self, moment):
        return self.filter(
            annulee=False, debut__lte=moment, fin__gt=moment,
        ).filter(Q(resolue_le__isnull=True) | Q(resolue_le__gt=moment))


class Indisponibilite(models.Model):

    class Nature(models.TextChoices):
        PANNE = "panne", _("Panne technique")
        MAINTENANCE = "maintenance", _("Maintenance")
        AUTRE = "autre", _("Autre indisponibilité")

    nature = models.CharField(max_length=20, choices=Nature.choices, default=Nature.AUTRE)
    annulee = models.BooleanField(default=False)
    declaree_par = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="indisponibilites_declarees",
    )
    resolue_le = models.DateTimeField(null=True, blank=True)
    cloturee_par = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="indisponibilites_cloturees",
    )
    resolution = models.CharField(max_length=255, blank=True)

    objects = IndisponibiliteQuerySet.as_manager()

    @property
    def fin_effective(self):
        return min(self.fin, self.resolue_le) if self.resolue_le else self.fin

    ligne = models.ForeignKey(
        LigneTrituration,
        on_delete=models.CASCADE,
        related_name="indisponibilites"
    )

    debut = models.DateTimeField()

    fin = models.DateTimeField()

    motif = models.CharField(max_length=255)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(debut__lt=models.F("fin")),
                name="indispo_debut_avant_fin"
            ),
            models.CheckConstraint(
                condition=Q(resolue_le__isnull=True) | Q(resolue_le__gt=models.F("debut")),
                name="indispo_resolution_apres_debut",
            ),
        ]

        indexes = [
            models.Index(
                fields=["ligne", "debut", "fin"]
            )
        ]

    def __str__(self):
        return f"{self.ligne.nom} : {self.motif}"

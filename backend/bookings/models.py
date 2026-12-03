
from django.db import models
from django.utils.translation import gettext_lazy as _
from django.conf import settings
from django.db.models import Q, F, Func
from core.choices import OrigineDonnees

from django.contrib.postgres.constraints import ExclusionConstraint
from django.contrib.postgres.fields import (
    DateTimeRangeField,
    RangeBoundary,
    RangeOperators,
)


class TsTzRange(Func):
    function = "TSTZRANGE"
    output_field = DateTimeRangeField()


class Reservation(models.Model):

    Origine = OrigineDonnees

    origine_donnees = models.CharField(max_length=16, choices=Origine.choices, default=Origine.NON_VERIFIEE)
    estimation_duree = models.JSONField(default=dict, blank=True)

    class Statut(models.TextChoices):
        EN_ATTENTE = "en_attente", _("En attente")
        CONFIRMEE = "confirmee", _("Confirmée")
        REFUSEE = "refusee", _("Refusée")
        ANNULEE = "annulee", _("Annulée")
        EXPIREE = "expiree", _("Expirée")
        A_REPLANIFIER = "a_replanifier", _("À replanifier")
        EN_RETARD = "en_retard", _("En retard")
        ABSENT = "absent", _("Absent")
        EN_COURS = "en_cours", _("En cours")
        TERMINEE = "terminee", _("Terminée")

    agriculteur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="reservations"
    )

    ligne = models.ForeignKey(
        "mills.LigneTrituration",
        on_delete=models.PROTECT,
        related_name="reservations"
    )

    quantite_estimee_kg = models.DecimalField(
        max_digits=10,
        decimal_places=2
    )

    type_olive = models.ForeignKey(
        "mills.TypeOlive",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="reservations",
    )
    rendement_huile_pct_applique = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True,
    )
    litres_estimes = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True,
    )
    tarif_tnd_kg_applique = models.DecimalField(
        max_digits=8, decimal_places=3, null=True, blank=True,
    )
    paiement_estime_tnd = models.DecimalField(
        max_digits=12, decimal_places=3, null=True, blank=True,
    )

    debut_prevu = models.DateTimeField()
    fin_prevue = models.DateTimeField()

    statut = models.CharField(
        max_length=20,
        choices=Statut.choices,
        default=Statut.EN_ATTENTE
    )

    expire_le = models.DateTimeField(
        null=True,
        blank=True
    )

    motif_decision = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["debut_prevu"]

        constraints = [
            models.CheckConstraint(
                condition=Q(quantite_estimee_kg__gt=0),
                name="booking_quantity_positive"
            ),

            models.CheckConstraint(
                condition=Q(debut_prevu__lt=F("fin_prevue")),
                name="booking_start_before_end"
            ),

            ExclusionConstraint(
                name="booking_line_no_overlap",
                expressions=[
                    (
                        TsTzRange(
                            "debut_prevu",
                            "fin_prevue",
                            RangeBoundary()
                        ),
                        RangeOperators.OVERLAPS,
                    ),
                    ("ligne", RangeOperators.EQUAL),
                ],
                condition=Q(
                    statut__in=[
                        "en_attente",
                        "confirmee",
                        "en_retard",
                        "en_cours",
                        "terminee",
                    ]
                ),
            ),
        ]

    def __str__(self):
        return (
            f"Réservation #{self.pk} - "
            f"{self.agriculteur.username}"
        )


class ListeAttente(models.Model):
    """File FIFO par ligne et jour civil (fuseau local) pour créneaux libérés."""

    class Statut(models.TextChoices):
        EN_ATTENTE = "en_attente", _("En file")
        PROPOSEE = "proposee", _("Créneau proposé")
        PROMUE = "promue", _("Réservation créée")
        EXPIREE = "expiree", _("Expirée")
        ANNULEE = "annulee", _("Annulée")

    agriculteur = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="listes_attente",
    )
    ligne = models.ForeignKey(
        "mills.LigneTrituration", on_delete=models.PROTECT, related_name="listes_attente",
    )
    quantite_estimee_kg = models.DecimalField(max_digits=10, decimal_places=2)
    jour = models.DateField()
    debut_souhaite = models.DateTimeField()
    statut = models.CharField(max_length=20, choices=Statut.choices, default=Statut.EN_ATTENTE)
    reservation = models.ForeignKey(
        Reservation, null=True, blank=True, on_delete=models.PROTECT, related_name="entrees_liste_attente",
    )
    motif = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at", "pk"]
        constraints = [
            models.CheckConstraint(
                condition=Q(quantite_estimee_kg__gt=0),
                name="liste_attente_quantity_positive",
            ),
            models.UniqueConstraint(
                fields=["ligne", "agriculteur", "jour"],
                condition=Q(statut__in=["en_attente", "proposee"]),
                name="liste_attente_unique_active_ligne_jour",
            ),
        ]

    def __str__(self):
        return f"Liste d'attente #{self.pk} — ligne {self.ligne_id}"


class HistoriqueReservation(models.Model):

    ancienne_ligne = models.ForeignKey(
        "mills.LigneTrituration", on_delete=models.PROTECT,
        null=True, blank=True, related_name="historiques_anciens",
    )
    nouvelle_ligne = models.ForeignKey(
        "mills.LigneTrituration", on_delete=models.PROTECT,
        null=True, blank=True, related_name="historiques_nouveaux",
    )

    reservation = models.ForeignKey(
        Reservation,
        on_delete=models.PROTECT,
        related_name="historique"
    )

    auteur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True
    )

    ancien_statut = models.CharField(
        max_length=20,
        blank=True
    )

    nouveau_statut = models.CharField(
        max_length=20,
        choices=Reservation.Statut.choices
    )

    ancien_debut_prevu = models.DateTimeField(
        null=True,
        blank=True
    )

    ancien_fin_prevue = models.DateTimeField(
        null=True,
        blank=True
    )

    nouveau_debut_prevu = models.DateTimeField(
        null=True,
        blank=True
    )

    nouveau_fin_prevue = models.DateTimeField(
        null=True,
        blank=True
    )

    motif = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Historique réservation #{self.reservation_id}"

class OperationTrituration(models.Model):

    contexte_estimation = models.JSONField(default=dict, blank=True)
    origine_donnees = models.CharField(max_length=16, choices=Reservation.Origine.choices, default=Reservation.Origine.NON_VERIFIEE)
    qualifie_par = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                                    related_name="operations_qualifiees")
    qualifie_le = models.DateTimeField(null=True, blank=True)
    qualification_motif = models.TextField(blank=True)

    reservation = models.OneToOneField(
        Reservation,
        on_delete=models.PROTECT,
        related_name="operation"
    )

    agent = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True
    )

    quantite_reelle_kg = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True
    )

    debut_reel = models.DateTimeField(
        null=True,
        blank=True
    )

    fin_reelle = models.DateTimeField(
        null=True,
        blank=True
    )

    observation = models.TextField(blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    Q(quantite_reelle_kg__isnull=True) |
                    Q(quantite_reelle_kg__gt=0)
                ),
                name="operation_quantity_positive"
            ),
            models.CheckConstraint(
                condition=Q(fin_reelle__isnull=True) | (
                    Q(debut_reel__isnull=False) & Q(fin_reelle__gt=F("debut_reel"))
                ),
                name="operation_start_before_end",
            ),
        ]

    def __str__(self):
        return f"Trituration réservation #{self.reservation_id}"


class RapportRecolte(models.Model):
    """Rapport post-trituration saisi par l’agent et envoyé à l’agriculteur."""

    reservation = models.OneToOneField(
        Reservation, on_delete=models.PROTECT, related_name="rapport_recolte",
    )
    operation = models.OneToOneField(
        OperationTrituration, on_delete=models.PROTECT, related_name="rapport_recolte",
    )
    auteur = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="rapports_recolte_emis",
    )
    quantite_reelle_kg = models.DecimalField(max_digits=10, decimal_places=2)
    litres_reels = models.DecimalField(max_digits=10, decimal_places=2)
    paiement_final_tnd = models.DecimalField(max_digits=12, decimal_places=3)
    acidite_pct = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    commentaire = models.TextField(blank=True)
    conseil_ia = models.TextField(
        blank=True,
        help_text=_("Conseil IA sur la qualité de l’huile pour l’agriculteur."),
    )
    envoye_le = models.DateTimeField(auto_now_add=True)
    lu_le = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-envoye_le", "-pk"]
        constraints = [
            models.CheckConstraint(
                condition=Q(quantite_reelle_kg__gt=0),
                name="rapport_quantite_positive",
            ),
            models.CheckConstraint(
                condition=Q(litres_reels__gt=0),
                name="rapport_litres_positifs",
            ),
            models.CheckConstraint(
                condition=Q(paiement_final_tnd__gte=0),
                name="rapport_paiement_non_negatif",
            ),
        ]

    def __str__(self):
        return f"Rapport récolte #{self.pk} — réservation {self.reservation_id}"


class NotificationReservation(models.Model):
    """Événement interne ; le message est traduit lors de sa lecture."""

    class Code(models.TextChoices):
        REPLANIFICATION = "replanification", _("Replanification nécessaire")
        INCIDENT_EN_COURS = "incident_en_cours", _("Incident pendant la trituration")
        CONFIRMATION = "confirmation", _("Réservation confirmée")
        REFUS = "refus", _("Réservation refusée")
        ANNULATION = "annulation", _("Réservation annulée")
        REPLANIFIEE = "replanifiee", _("Nouvel horaire demandé")
        PANNE = "panne", _("Panne affectant la réservation")
        ALTERNATIVE = "alternative", _("Autre huilerie proposée")
        PROPOSITION_REPLANIFICATION = "proposition_replanification", _("Proposition de replanification")
        LISTE_ATTENTE = "liste_attente", _("Créneau libéré depuis la liste d'attente")
        EN_RETARD = "en_retard", _("Agriculteur en retard")
        ABSENT = "absent", _("Agriculteur absent")
        RAPPORT = "rapport", _("Rapport de récolte disponible")

    cle_evenement = models.CharField(max_length=100, null=True, blank=True)
    proposition = models.JSONField(default=dict, blank=True)

    destinataire = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications_reservations",
    )
    reservation = models.ForeignKey(
        Reservation, on_delete=models.PROTECT, related_name="notifications",
    )
    indisponibilite = models.ForeignKey(
        "mills.Indisponibilite", on_delete=models.PROTECT, null=True, blank=True,
        related_name="notifications",
    )
    code = models.CharField(max_length=30, choices=Code.choices)
    motif = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    lu_le = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-pk"]
        indexes = [models.Index(fields=["destinataire", "lu_le"])]
        constraints = [models.UniqueConstraint(fields=["destinataire", "code", "cle_evenement"],
                       condition=Q(cle_evenement__isnull=False), name="notification_event_recipient_unique")]

    @property
    def message(self):
        templates = {
            self.Code.REPLANIFICATION: _(
                "La réservation #%(id)s doit être replanifiée."
            ),
            self.Code.INCIDENT_EN_COURS: _(
                "Un incident affecte la trituration de la réservation #%(id)s."
            ),
            self.Code.CONFIRMATION: _("La réservation #%(id)s est confirmée."),
            self.Code.REFUS: _("La réservation #%(id)s a été refusée."),
            self.Code.ANNULATION: _("La réservation #%(id)s a été annulée."),
            self.Code.REPLANIFIEE: _("Un nouvel horaire a été demandé pour la réservation #%(id)s ; la confirmation reste nécessaire."),
            self.Code.PANNE: _("Une panne affecte la réservation #%(id)s ; une replanification est nécessaire."),
            self.Code.ALTERNATIVE: _("Une autre huilerie est proposée pour la réservation #%(id)s. Vérifiez le créneau avant de réserver."),
            self.Code.PROPOSITION_REPLANIFICATION: _(
                "Une proposition de replanification est prête pour la réservation #%(id)s ; validez-la avant d'informer l'agriculteur."
            ),
            self.Code.LISTE_ATTENTE: _(
                "Un créneau libéré vous est proposé pour la réservation #%(id)s depuis la liste d'attente."
            ),
            self.Code.EN_RETARD: _("L'agriculteur est en retard pour la réservation #%(id)s."),
            self.Code.ABSENT: _("L'agriculteur est absent pour la réservation #%(id)s ; le créneau est libéré."),
            self.Code.RAPPORT: _("Le rapport de récolte de la réservation #%(id)s est disponible."),
        }
        return templates[self.code] % {"id": self.reservation_id}

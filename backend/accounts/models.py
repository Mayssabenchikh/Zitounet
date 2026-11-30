from django.db import models
from django.db.models.functions import Lower
from django.utils.translation import gettext_lazy as _
from django.contrib.auth.models import AbstractUser


class User(AbstractUser):

    class Role(models.TextChoices):
        AGRICULTEUR = "agriculteur", _("Agriculteur")
        PROPRIETAIRE = "proprietaire", _("Propriétaire")
        AGENT = "agent", _("Agent d'huilerie")
        ADMIN = "admin", _("Administrateur")

    email = models.EmailField()

    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.AGRICULTEUR
    )

    phone_number = models.CharField(
        max_length=20,
        blank=True
    )

    preferred_language = models.CharField(
        max_length=2, choices=[("fr", "Français"), ("ar", "العربية"), ("en", "English")], default="fr",
    )

    class Meta:
        verbose_name = _("user")
        verbose_name_plural = _("users")
        constraints = [
            models.UniqueConstraint(Lower("email"), name="accounts_user_email_ci_unique"),
        ]

    def __str__(self):
        return self.username

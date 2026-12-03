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

    must_change_password = models.BooleanField(default=False)

    class Meta:
        verbose_name = _("user")
        verbose_name_plural = _("users")
        constraints = [
            models.UniqueConstraint(Lower("email"), name="accounts_user_email_ci_unique"),
        ]

    def __str__(self):
        return self.username


class LoginOTPChallenge(models.Model):
    """Défi OTP email après validation du mot de passe (connexion en 2 étapes)."""

    token = models.CharField(max_length=64, unique=True, db_index=True)
    user = models.ForeignKey("accounts.User", on_delete=models.CASCADE, related_name="otp_challenges")
    code_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    consumed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [
            models.Index(fields=["user", "consumed_at"]),
        ]

    def __str__(self):
        return f"OTP {self.user_id} @ {self.created_at:%Y-%m-%d %H:%M}"

from datetime import date, datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext as _

from bookings.models import Reservation
from bookings.services import creer_reservation
from mills.models import Huilerie, LigneTrituration, PlageOuverture
from mills.geography import definir_localisation


class Command(BaseCommand):
    help = "Crée ou identifie un scénario fictif reproductible, sans remplacer ses paramètres."

    def add_arguments(self, parser):
        parser.add_argument("--date", type=date.fromisoformat, required=True,
                            help="Date future YYYY-MM-DD, interprétée dans Africa/Tunis.")
        parser.add_argument("--localiser", action="store_true",
                            help="Ajoute un point fictif à Sfax, réservé à la démonstration.")

    @transaction.atomic
    def handle(self, *args, **options):
        start = timezone.make_aware(datetime.combine(options["date"], time(8)))
        if start <= timezone.now():
            raise CommandError(_("Le créneau doit être dans le futur."))
        users = get_user_model().objects
        actors = {}
        for name, role in [("demo_agriculteur", "agriculteur"), ("demo_proprietaire", "proprietaire")]:
            user, created = users.get_or_create(
                username=name, defaults={"email": f"{name}@example.test", "role": role},
            )
            if created:
                user.set_unusable_password()
                user.save(update_fields=["password"])
            elif user.email != f"{name}@example.test" or user.role != role:
                raise CommandError(_("Un compte existant utilise un identifiant de démonstration."))
            actors[role] = user
        # Sérialise deux exécutions du scénario pour le même propriétaire.
        get_user_model().objects.select_for_update().get(pk=actors["proprietaire"].pk)
        mill, _created = Huilerie.objects.get_or_create(
            proprietaire=actors["proprietaire"], nom="[DÉMO] Huilerie pédagogique de Sfax",
            defaults={"adresse": "Sfax — données fictives", "gouvernorat": "Sfax", "statut": "active", "origine_donnees": "fictive"},
        )
        if mill.origine_donnees != "fictive":
            mill.origine_donnees = "fictive"
            mill.save(update_fields=["origine_donnees"])
        line, _created = LigneTrituration.objects.get_or_create(
            huilerie=mill, nom="[DÉMO] Ligne 1",
            defaults={"capacite_kg_h": 1000, "tampon_minutes": 15},
        )
        if options["localiser"]:
            definir_localisation(auteur=actors["proprietaire"], huilerie_id=mill.pk,
                                longitude=10.76, latitude=34.74)
        PlageOuverture.objects.get_or_create(
            huilerie=mill, debut=start, fin=start + timedelta(hours=10), statut="ouverte",
        )
        booking = Reservation.objects.filter(
            agriculteur=actors["agriculteur"], ligne=line, debut_prevu=start,
        ).first()
        if booking is None:
            booking = creer_reservation(
                agriculteur=actors["agriculteur"], ligne_id=line.pk,
                quantite_kg=1500, debut_prevu=start,
                origine_donnees="fictive",
            )
        elif booking.origine_donnees != "fictive":
            booking.origine_donnees = "fictive"
            booking.save(update_fields=["origine_donnees"])
        self.stdout.write(_("Scénario fictif prêt. Réservation : %(id)s") % {"id": booking.pk})

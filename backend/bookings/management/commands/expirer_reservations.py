from django.core.management.base import BaseCommand
from django.utils.translation import gettext as _

from bookings.services import expirer_reservations


class Command(BaseCommand):
    help = "Expire les demandes provisoires échues et libère leurs créneaux."

    def handle(self, *args, **options):
        count = expirer_reservations()
        self.stdout.write(_("Réservations expirées : %(count)s") % {"count": count})

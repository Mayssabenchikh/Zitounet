from rest_framework import serializers

from bookings.models import Reservation
from core.serializers import InputSerializer


class QualificationSerializer(InputSerializer):
    origine_donnees = serializers.ChoiceField(choices=Reservation.Origine.choices)
    motif = serializers.CharField(max_length=2000)

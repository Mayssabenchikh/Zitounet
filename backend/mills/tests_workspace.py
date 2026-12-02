from datetime import timedelta
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from bookings.models import Reservation
from bookings.services import confirmer_reservation, verifier_disponibilite_ligne
from bookings.tests import BookingFixtures
from .models import HuilerieMembre, Indisponibilite


class WorkspacePermissionTests(BookingFixtures, TestCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.agent = get_user_model().objects.create_user(username="ui-agent", email="ui-agent@example.test", role="agent")
        self.member = HuilerieMembre.objects.create(huilerie=self.mill, utilisateur=self.agent, role_local="agent")

    def test_mill_permissions_reflect_local_membership_and_are_not_writable(self):
        url = f"/api/gestion/huileries/{self.mill.pk}/"
        self.client.force_authenticate(self.agent)
        permissions = self.client.get(url).data['permissions']
        self.assertEqual(permissions, {'gerer': False, 'operer': True, 'signaler_panne': False, 'gerer_membres': False})
        self.member.peut_signaler_panne = True
        self.member.save()
        permissions = self.client.get(url).data['permissions']
        self.assertEqual(permissions, {'gerer': False, 'operer': True, 'signaler_panne': True, 'gerer_membres': False})
        self.member.role_local = 'gestionnaire'
        self.member.save()
        permissions = self.client.get(url).data['permissions']
        self.assertTrue(permissions['gerer'])
        self.assertTrue(permissions['signaler_panne'])
        self.assertFalse(permissions['gerer_membres'])
        self.assertEqual(self.client.patch(url, {'permissions': {'gerer_membres': True}}, format='json').status_code, 400)
        self.client.force_authenticate(self.owner)
        self.assertTrue(all(self.client.get(url).data['permissions'].values()))

    def test_booking_actions_follow_status_owner_and_membership(self):
        booking = self.book()
        url = f'/api/reservations/{booking.pk}/'
        self.client.force_authenticate(self.farmer)
        self.assertEqual(self.client.get(url).data['actions_autorisees'], ['annuler', 'replanifier'])
        self.client.force_authenticate(self.agent)
        self.assertEqual(self.client.get(url).data['actions_autorisees'], [])
        self.client.force_authenticate(self.owner)
        self.assertIn('confirmer', self.client.get(url).data['actions_autorisees'])
        self.assertEqual(self.client.get('/api/reservations/').data['results'][0]['actions_autorisees'], self.client.get(url).data['actions_autorisees'])
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        self.client.force_authenticate(self.agent)
        self.assertNotIn('demarrer', self.client.get(url).data['actions_autorisees'])
        Reservation.objects.filter(pk=booking.pk).update(statut='en_cours')
        self.assertEqual(self.client.get(url).data['actions_autorisees'], ['terminer'])
        self.member.active = False
        self.member.save()
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_expired_hold_has_no_suggested_actions(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=self.start - timedelta(days=3))
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.get(f'/api/reservations/{booking.pk}/').data['actions_autorisees'], [])

    def test_superuser_is_recognized_independently_of_global_role(self):
        self.farmer.is_superuser = True
        self.farmer.save()
        self.client.force_authenticate(self.farmer)
        data = self.client.get('/api/auth/profil/').data
        self.assertTrue(data['is_administrator'])
        self.assertFalse(data['can_access_admin'])
        self.assertEqual(self.client.patch('/api/auth/profil/', {'is_administrator': False}, format='json').status_code, 400)

    def test_day_planning_includes_overlapping_bookings_across_midnight(self):
        start = self.start.astimezone(ZoneInfo('Africa/Tunis')).replace(hour=23)
        self.opening.debut = start - timedelta(hours=1)
        self.opening.fin = start + timedelta(hours=6)
        self.opening.save()
        booking = self.book(debut_prevu=start)
        next_day = (start + timedelta(days=1)).replace(hour=0)
        self.client.force_authenticate(self.farmer)
        response = self.client.get('/api/reservations/', {'fin_apres': next_day.isoformat(), 'debut_avant': (next_day + timedelta(days=1)).isoformat()})
        self.assertEqual(response.data['count'], 1)
        self.assertEqual(response.data['results'][0]['id'], booking.pk)
        self.assertEqual(self.client.get('/api/reservations/', {'fin_apres': booking.fin_prevue.isoformat()}).data['count'], 0)


class PublicCalendarTests(BookingFixtures, TestCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()

    def calendar(self, **changes):
        body = {'quantite_kg': '1500', 'debut_prevu': self.start.isoformat(),
                'fin': (self.start + timedelta(hours=6)).isoformat(), 'limite': 3}
        return self.client.post(f'/api/huileries/{self.mill.pk}/creneaux/', {**body, **changes}, format='json')

    def test_calendar_uses_booking_rules_with_no_private_identity_or_booking_creation(self):
        booking = self.book()
        response = self.calendar()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Cache-Control'], 'no-store')
        slots = response.data['creneaux']
        self.assertEqual(len(slots), 2)
        self.assertEqual(slots[0]['debut_prevu'], booking.fin_prevue)
        self.assertEqual(slots[1]['debut_prevu'], slots[0]['fin_prevue'])
        for slot in slots:
            self.assertTrue(verifier_disponibilite_ligne(ligne_id=slot['ligne_id'], quantite_kg=1500, debut_prevu=slot['debut_prevu'])['disponible'])
        self.assertEqual(Reservation.objects.count(), 1)
        for name in ['agriculteur', 'proprietaire', self.farmer.email, self.owner.email]:
            self.assertNotIn(name, response.content.decode())

    def test_period_end_is_strictly_respected_and_exact_fit_is_allowed(self):
        self.assertEqual(self.calendar(fin=(self.start + timedelta(minutes=104)).isoformat()).data['creneaux'], [])
        self.assertEqual(len(self.calendar(fin=(self.start + timedelta(minutes=105)).isoformat()).data['creneaux']), 1)

    def test_incidents_are_never_offered_as_available(self):
        Indisponibilite.objects.create(ligne=self.line, debut=self.start, fin=self.start + timedelta(hours=8))
        self.assertEqual(self.calendar().data['creneaux'], [])

    def test_validates_period_quantity_timezone_limits_and_unknown_fields(self):
        for change in [{'fin': self.start.isoformat()}, {'fin': (self.start + timedelta(days=8)).isoformat()},
                       {'quantite_kg': '0'}, {'fin': self.start.replace(tzinfo=None).isoformat()},
                       {'limite': True}, {'limite': 21}, {'agriculteur_id': self.farmer.pk}]:
            with self.subTest(change=change):
                self.assertEqual(self.calendar(**change).status_code, 400)

    def test_inactive_mill_is_hidden_and_inactive_line_has_no_slots(self):
        self.line.active = False
        self.line.save()
        self.assertEqual(self.calendar().data['creneaux'], [])
        self.mill.statut = 'suspendue'
        self.mill.save()
        self.assertEqual(self.calendar().status_code, 404)

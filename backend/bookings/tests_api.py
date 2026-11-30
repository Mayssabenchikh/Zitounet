from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from mills.models import HuilerieMembre
from .models import NotificationReservation, Reservation
from .tests import BookingFixtures


class BookingAPITests(BookingFixtures, TestCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.farmer)
        self.other = get_user_model().objects.create_user(username="other-farmer", email="other@example.test")
        self.agent = get_user_model().objects.create_user(username="api-agent", email="agent@example.test", role="agent")
        self.membership = HuilerieMembre.objects.create(huilerie=self.mill, utilisateur=self.agent, role_local="agent")

    def create(self, **changes):
        body = {"ligne_id": self.line.pk, "quantite_kg": "1500", "debut_prevu": self.start.isoformat()}
        return self.client.post("/api/reservations/", {**body, **changes}, format="json")

    def action(self, booking, action, body=None):
        return self.client.post(f"/api/reservations/{booking.pk}/{action}/", body or {}, format="json")

    def test_anonymous_cannot_read_private_resources_or_create(self):
        self.client.force_authenticate(None)
        for url in ["reservations", "operations", "notifications", "statistiques"]:
            self.assertEqual(self.client.get(f"/api/{url}/").status_code, 403)
        self.assertEqual(self.create().status_code, 403)

    def test_create_derives_farmer_and_rejects_client_status_and_identity(self):
        for changes in [{"agriculteur_id": self.other.pk}, {"statut": "confirmee"}, {"fin_prevue": self.start.isoformat()}]:
            with self.subTest(changes=changes):
                self.assertEqual(self.create(**changes).status_code, 400)
        response = self.create()
        self.assertEqual(response.status_code, 201)
        booking = Reservation.objects.get(pk=response.data["id"])
        self.assertEqual(booking.agriculteur_id, self.farmer.pk)
        self.assertEqual(booking.historique.count(), 1)
        self.assertEqual(booking.statut, "en_attente")
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertNotIn("email", response.content.decode())
        self.assertEqual(self.create().status_code, 409)

    def test_private_lists_details_history_operations_and_actions_are_scoped(self):
        booking = self.book()
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get("/api/reservations/").data["count"], 0)
        for suffix in ["", "historique/"]:
            self.assertEqual(self.client.get(f"/api/reservations/{booking.pk}/{suffix}").status_code, 404)
        self.assertEqual(self.action(booking, "annuler").status_code, 404)
        self.assertEqual(self.client.get("/api/statistiques/").data["reservations"], 0)
        self.assertEqual(self.client.get("/api/operations/").data["count"], 0)

    def test_local_agent_can_read_but_cannot_confirm_or_cancel(self):
        booking = self.book()
        self.client.force_authenticate(self.agent)
        self.assertEqual(self.client.get("/api/reservations/").data["count"], 1)
        self.assertEqual(self.action(booking, "confirmer").status_code, 403)
        self.assertEqual(self.action(booking, "annuler").status_code, 403)
        self.membership.active = False
        self.membership.save()
        self.assertEqual(self.client.get("/api/reservations/").data["count"], 0)
        self.assertEqual(self.action(booking, "demarrer").status_code, 404)

    def test_confirmation_replanning_and_farmer_cancel(self):
        booking = self.book()
        self.assertEqual(self.action(booking, "confirmer").status_code, 403)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.action(booking, "confirmer", {"statut": "terminee"}).status_code, 400)
        self.assertEqual(self.action(booking, "confirmer").data["statut"], "confirmee")
        self.assertEqual(self.action(booking, "a-replanifier", {"motif": "Incident test"}).data["statut"], "a_replanifier")
        self.client.force_authenticate(self.farmer)
        self.assertEqual(self.action(booking, "replanifier", {"debut_prevu": (self.start + timedelta(hours=3)).isoformat()}).data["statut"], "en_attente")
        self.assertEqual(self.action(booking, "annuler").data["statut"], "annulee")
        self.assertEqual(self.client.get(f"/api/reservations/{booking.pk}/historique/").data["count"], 5)

    def test_refusal_requires_reason_and_is_recorded(self):
        booking = self.book()
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.action(booking, "refuser").status_code, 400)
        self.assertEqual(self.action(booking, "refuser", {"motif": "Test refus"}).data["statut"], "refusee")

    def test_expiry_commits_even_when_transition_is_rejected(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=self.start - timedelta(days=3))
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.action(booking, "confirmer").status_code, 400)
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "expiree")

    def test_operations_start_finish_real_dates_and_quantities(self):
        booking = self.book()
        self.client.force_authenticate(self.owner)
        self.action(booking, "confirmer")
        self.client.force_authenticate(self.agent)
        self.assertEqual(self.action(booking, "demarrer").status_code, 400)
        with patch("bookings.services.timezone.now", return_value=self.start):
            self.assertEqual(self.action(booking, "demarrer").data["statut"], "en_cours")
        self.assertEqual(self.action(booking, "terminer", {"quantite_reelle_kg": 0}).status_code, 400)
        with patch("bookings.services.timezone.now", return_value=self.start + timedelta(minutes=100)):
            self.assertEqual(self.action(booking, "terminer", {"quantite_reelle_kg": "1450"}).data["statut"], "terminee")
        response = self.client.get("/api/operations/")
        self.assertEqual(response.data["count"], 1)
        operation_id = response.data["results"][0]["id"]
        self.assertEqual(self.client.get(f"/api/operations/{operation_id}/").status_code, 200)
        with patch("django.utils.timezone.now", return_value=self.start + timedelta(minutes=101)):
            self.assertEqual(self.client.get("/api/statistiques/").data["quantite_traitee_kg"], 1450)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f"/api/operations/{operation_id}/").status_code, 404)

    def test_filters_validate_and_never_expand_scope(self):
        self.book()
        for query in ["statut=invented", "huilerie_id=-1", "debut_apres=2027-01-01T09:00:00", "agriculteur_id=1"]:
            self.assertEqual(self.client.get(f"/api/reservations/?{query}").status_code, 400)
        self.assertEqual(self.client.get("/api/reservations/?statut=confirmee").data["count"], 0)
        self.assertEqual(self.client.get(f"/api/reservations/?huilerie_id={self.mill.pk}").data["count"], 1)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f"/api/reservations/?huilerie_id={self.mill.pk}").data["count"], 0)

    def test_notifications_are_recipient_only_and_read_is_idempotent(self):
        booking = self.book()
        notification = NotificationReservation.objects.create(reservation=booking, destinataire=self.farmer,
                                                               code="replanification")
        messages = []
        for lang in ["fr", "ar", "en"]:
            response = self.client.get("/api/notifications/", HTTP_ACCEPT_LANGUAGE=lang)
            messages.append(response.data["results"][0]["message"])
        self.assertEqual(len(set(messages)), 3)
        url = f"/api/notifications/{notification.pk}/lire/"
        first = self.client.post(url, {}, format="json").data["lu_le"]
        self.assertEqual(self.client.post(url, {}, format="json").data["lu_le"], first)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.get("/api/notifications/").data["count"], 0)
        self.assertEqual(self.client.post(url, {}, format="json").status_code, 404)

    def test_unread_notification_filter_counts_only_the_current_recipients_unread_rows(self):
        booking = self.book()
        unread = NotificationReservation.objects.create(reservation=booking, destinataire=self.farmer,
                                                        code="replanification")
        read = NotificationReservation.objects.create(reservation=booking, destinataire=self.farmer,
                                                      code="confirmation", lu_le=self.start)
        NotificationReservation.objects.create(reservation=booking, destinataire=self.other,
                                               code="confirmation")
        response = self.client.get("/api/notifications/?non_lues=true")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["id"], unread.pk)
        self.assertNotEqual(response.data["results"][0]["id"], read.pk)

    def test_real_session_csrf_is_required_for_booking_creation(self):
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(self.farmer)
        body = {"ligne_id": self.line.pk, "quantite_kg": 1500, "debut_prevu": self.start.isoformat()}
        self.assertEqual(client.post("/api/reservations/", body, format="json").status_code, 403)
        token = client.get("/api/auth/session/").data["csrfToken"]
        self.assertEqual(client.post("/api/reservations/", body, format="json", HTTP_X_CSRFTOKEN=token).status_code, 201)

from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from bookings.tests import BookingFixtures
from .models import Huilerie, HuilerieMembre, Indisponibilite


class ManagementAPITests(BookingFixtures, TestCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.owner)
        users = get_user_model().objects
        self.agent = users.create_user(username="manage-agent", email="manage-agent@example.test", role="agent")
        self.manager = users.create_user(username="local-manager", email="manager@example.test", role="agent")
        self.other_owner = users.create_user(username="other-owner", email="other-owner@example.test", role="proprietaire")
        self.membership = HuilerieMembre.objects.create(huilerie=self.mill, utilisateur=self.agent, role_local="agent")
        HuilerieMembre.objects.create(huilerie=self.mill, utilisateur=self.manager, role_local="gestionnaire")
        self.base = f"/api/gestion/huileries/{self.mill.pk}/"

    def test_anonymous_farmer_and_unrelated_owner_have_no_management_access(self):
        for actor in [None, self.farmer, self.other_owner]:
            self.client.force_authenticate(actor)
            with self.subTest(actor=actor):
                self.assertEqual(self.client.get(self.base).status_code, 403 if actor is None else 404)
                if actor:
                    self.assertEqual(self.client.get("/api/gestion/huileries/").data["count"], 0)

    def test_owner_creates_draft_activates_and_updates_without_direct_model_write(self):
        response = self.client.post("/api/gestion/huileries/", {
            "nom": "[TEST] Nouvelle", "adresse": "Fictive", "gouvernorat": "Sfax",
        }, format="json")
        self.assertEqual(response.status_code, 201)
        pk = response.data["id"]
        self.assertEqual(response.data["statut"], "brouillon")
        self.assertEqual(self.client.get(f"/api/huileries/{pk}/").status_code, 404)
        response = self.client.patch(f"/api/gestion/huileries/{pk}/", {"statut": "active"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(f"/api/huileries/{pk}/").status_code, 200)
        self.assertEqual(self.client.patch(self.base, {"proprietaire_id": self.other_owner.pk}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(self.base).status_code, 405)

    def test_archive_preserves_history_and_reschedules_future_bookings(self):
        booking = self.book()
        original_history_count = booking.historique.count()
        response = self.client.post(self.base + "archiver/", {}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["statut"], "archivee")
        self.assertIsNotNone(response.data["archivee_le"])
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertEqual(booking.historique.count(), original_history_count + 1)
        self.assertTrue(Huilerie.objects.filter(pk=self.mill.pk).exists())
        self.assertEqual(self.client.get(f"/api/huileries/{self.mill.pk}/").status_code, 404)
        managed = self.client.get(self.base)
        self.assertEqual(managed.status_code, 200)
        self.assertFalse(managed.data["permissions"]["gerer"])
        self.assertIsNotNone(managed.data["archivee_le"])

        repeated = self.client.post(self.base + "archiver/", {}, format="json")
        self.assertEqual(repeated.status_code, 200)
        booking.refresh_from_db()
        self.assertEqual(booking.historique.count(), original_history_count + 1)

    def test_archive_requires_management_and_cannot_be_set_with_patch(self):
        self.assertEqual(self.client.patch(self.base, {"statut": "archivee"}, format="json").status_code, 400)
        self.client.force_authenticate(self.other_owner)
        self.assertEqual(self.client.post(self.base + "archiver/", {}, format="json").status_code, 404)
        self.client.force_authenticate(self.owner)
        self.client.post(self.base + "archiver/", {}, format="json")
        self.assertEqual(self.client.patch(self.base, {"nom": "Renamed"}, format="json").status_code, 400)

    def test_agent_reads_but_manager_edits_and_revoked_membership_removes_access(self):
        self.client.force_authenticate(self.agent)
        self.assertEqual(self.client.get(self.base + "lignes/").data["count"], 1)
        self.assertEqual(self.client.patch(self.base, {"nom": "Denied"}, format="json").status_code, 403)
        self.client.force_authenticate(self.manager)
        self.assertEqual(self.client.patch(self.base, {"telephone": "123"}, format="json").status_code, 200)
        self.client.force_authenticate(self.agent)
        self.membership.active = False
        self.membership.save()
        self.assertEqual(self.client.get(self.base).status_code, 404)

    def test_line_create_validate_and_deactivate_impacts_reservations(self):
        response = self.client.post(self.base + "lignes/", {"nom": "Test rapide", "capacite_kg_h": 2000}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["tampon_minutes"], 15)
        self.assertEqual(self.client.post(self.base + "lignes/", {"nom": "Bad", "capacite_kg_h": True}, format="json").status_code, 400)
        self.assertEqual(self.client.post(self.base + "lignes/", {"nom": "Bad", "capacite_kg_h": 10, "active": False}, format="json").status_code, 400)
        booking = self.book()
        response = self.client.patch(f"/api/gestion/lignes/{self.line.pk}/", {"active": False}, format="json")
        self.assertEqual(response.status_code, 200)
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertEqual(booking.notifications.count(), 1)

    def test_opening_create_close_and_soft_remove_validate_dates_and_impact(self):
        booking = self.book()
        body = {"debut": self.start.isoformat(), "fin": (self.start + timedelta(hours=3)).isoformat(),
                "statut": "fermee", "motif": "Fermeture test"}
        response = self.client.post(self.base + "horaires/", body, format="json")
        self.assertEqual(response.status_code, 201)
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        pk = response.data["id"]
        self.assertEqual(self.client.patch(f"/api/gestion/horaires/{pk}/", {"active": False}, format="json").status_code, 200)
        body["debut"] = self.start.replace(tzinfo=None).isoformat()
        self.assertEqual(self.client.post(self.base + "horaires/", body, format="json").status_code, 400)

    def test_agent_report_permission_is_required_and_maintenance_remains_manager_only(self):
        self.client.force_authenticate(self.agent)
        url = f"/api/gestion/lignes/{self.line.pk}/incidents/"
        body = {"debut": self.start.isoformat(), "fin": (self.start + timedelta(hours=1)).isoformat(), "motif": "Test panne"}
        self.assertEqual(self.client.post(url, body, format="json").status_code, 403)
        self.membership.peut_signaler_panne = True
        self.membership.save()
        self.assertEqual(self.client.post(url, body, format="json").status_code, 201)
        self.assertEqual(self.client.post(url, {**body, "nature": "maintenance"}, format="json").status_code, 403)

    def test_incident_extend_cancel_and_resolve_use_services(self):
        url = f"/api/gestion/lignes/{self.line.pk}/incidents/"
        body = {"debut": self.start.isoformat(), "fin": (self.start + timedelta(hours=1)).isoformat(), "motif": "Test"}
        pk = self.client.post(url, body, format="json").data["id"]
        base = f"/api/gestion/incidents/{pk}/"
        self.assertEqual(self.client.post(base + "prolonger/", {"fin": (self.start + timedelta(hours=2)).isoformat()}, format="json").status_code, 200)
        self.assertEqual(self.client.post(base + "annuler/", {"motif": "Erreur test"}, format="json").status_code, 200)
        self.assertTrue(Indisponibilite.objects.get(pk=pk).annulee)
        incident = Indisponibilite.objects.create(ligne=self.line, debut=timezone.now() - timedelta(minutes=1),
                                                  fin=self.start, motif="Test en cours")
        self.assertEqual(self.client.post(f"/api/gestion/incidents/{incident.pk}/resoudre/", {"resolution": "Réparée"}, format="json").status_code, 200)
        self.client.force_authenticate(self.other_owner)
        self.assertEqual(self.client.get(base).status_code, 404)

    def test_members_only_owner_can_list_grant_revoke_and_transfer(self):
        self.client.force_authenticate(self.manager)
        self.assertEqual(self.client.get(self.base + "membres/").status_code, 403)
        self.client.force_authenticate(self.owner)
        response = self.client.post(self.base + "membres/", {"utilisateur_id": self.agent.pk, "role_local": "agent", "peut_signaler_panne": True}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(self.base + "membres/").data["count"], 2)
        self.assertEqual(self.client.post(self.base + f"membres/{self.agent.pk}/retirer/", {}, format="json").status_code, 200)
        self.membership.refresh_from_db()
        self.assertFalse(self.membership.active)
        response = self.client.post(self.base + "transferer/", {"proprietaire_id": self.other_owner.pk}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(self.base).status_code, 404)
        self.mill.refresh_from_db()
        self.assertEqual(self.mill.proprietaire_id, self.other_owner.pk)

    def test_admin_reads_all_mills_and_permissions_do_not_depend_on_global_agent_role(self):
        self.other_owner.role = "admin"
        self.other_owner.save()
        self.client.force_authenticate(self.other_owner)
        self.assertEqual(self.client.get("/api/gestion/huileries/").data["count"], 1)
        self.assertEqual(self.client.get(self.base + "lignes/")["Cache-Control"], "no-store")
        body = {"nom": "[TEST] Créée par admin", "adresse": "Fictive", "gouvernorat": "Sfax", "proprietaire_id": self.owner.pk}
        response = self.client.post("/api/gestion/huileries/", body, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["proprietaire_id"], self.owner.pk)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.post("/api/gestion/huileries/", {**body, "proprietaire_id": self.agent.pk}, format="json").status_code, 403)

    def test_incident_actions_do_not_accept_get_and_detail_does_not_accept_post(self):
        incident = Indisponibilite.objects.create(ligne=self.line, debut=self.start, fin=self.start + timedelta(hours=1))
        self.assertEqual(self.client.get(f"/api/gestion/incidents/{incident.pk}/annuler/").status_code, 405)
        self.assertEqual(self.client.post(f"/api/gestion/incidents/{incident.pk}/", {}, format="json").status_code, 405)

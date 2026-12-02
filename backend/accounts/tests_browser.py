"""Parcours React réel : sessions séparées, conflit, confirmation et annulation."""

import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import subprocess
from unittest import skipUnless

from django.contrib.auth import get_user_model
from django.test import LiveServerTestCase, override_settings, tag
from django.utils import timezone
from datetime import timedelta

from bookings.models import HistoriqueReservation, Reservation
from bookings.tests import BookingFixtures
from core.test_support import FRONTEND_AVAILABLE, vite_server
from mills.models import HuilerieMembre, Indisponibilite, LigneTrituration, PlageOuverture


@tag("browser")
@skipUnless(os.environ.get("ZITOUNET_BROWSER_TESTS") == "1", "Navigateur réel : scripts/check_quality.py --browser")
@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class BrowserJourneyTests(BookingFixtures, LiveServerTestCase):
    host = "127.0.0.1"

    def test_two_farmers_conflict_owner_confirms_farmer_cancels_and_languages(self):
        self.assertTrue(FRONTEND_AVAILABLE, "Node et npm ci dans frontend sont nécessaires.")
        chrome = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")
        self.assertIsNotNone(chrome, "Chrome/Chromium requis pour --browser ; aucune installation automatique.")
        other = get_user_model().objects.create_user(username="other-farmer", email="other@example.test")
        agent = get_user_model().objects.create_user(username="browser-agent", email="agent@example.test", role="agent")
        admin = get_user_model().objects.create_user(username="browser-admin", email="admin@example.test", role="admin")
        operations_farmer = get_user_model().objects.create_user(username="operations-farmer", email="operations@example.test")
        HuilerieMembre.objects.create(huilerie=self.mill, utilisateur=agent, role_local="agent", peut_signaler_panne=True)
        operation_line = LigneTrituration.objects.create(huilerie=self.mill, nom="[TEST] Ligne opérations", capacite_kg_h=1000)
        now = timezone.now()
        PlageOuverture.objects.create(huilerie=self.mill, debut=now - timedelta(hours=1), fin=now + timedelta(hours=4))
        operation_booking = Reservation.objects.create(agriculteur=operations_farmer, ligne=operation_line,
            quantite_estimee_kg=500, debut_prevu=now - timedelta(minutes=5), fin_prevue=now + timedelta(minutes=40), statut="confirmee")
        password = secrets.token_urlsafe(24)
        for user in (self.farmer, other, self.owner, agent, admin):
            user.set_password(password)
            user.save(update_fields=["password"])
        with vite_server(self.live_server_url) as origin:
            config = {"origin": origin, "chrome": chrome, "password": password,
                      "farmer": self.farmer.username, "other": other.username, "owner": self.owner.username,
                      "agent": agent.username, "admin": admin.username, "millId": self.mill.pk,
                      "operationBooking": operation_booking.pk,
                      "start": timezone.localtime(self.start).strftime("%Y-%m-%dT%H:%M")}
            if os.environ.get("ZITOUNET_CAPTURE_PREVIEWS") == "1":
                config["screenshots"] = str(Path(__file__).resolve().parents[2] / "artifacts/previews/portal")
            driver = Path(__file__).resolve().parents[2] / "scripts/browser_journey.mjs"
            process = subprocess.Popen([shutil.which("node"), str(driver)], text=True, stdin=subprocess.PIPE,
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
            try:
                output, errors = process.communicate(json.dumps(config), timeout=120)
            except subprocess.TimeoutExpired:
                # Arrêter aussi Chrome, enfant de Node, avant de libérer le serveur de test.
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.communicate(timeout=5)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.communicate(timeout=5)
                self.fail("Le parcours navigateur a dépassé 120 secondes ; ses processus ont été arrêtés.")
        self.assertEqual(process.returncode, 0, output + errors)
        report = json.loads(output)
        self.assertEqual(report["bookingWrites"], [1, 1])
        self.assertEqual(report["runtimeErrors"], [])
        booking = Reservation.objects.get(debut_prevu=self.start)
        winner_id = (self.farmer.pk, other.pk)[report["winner"]]
        self.assertEqual(booking.agriculteur_id, winner_id)
        self.assertEqual(booking.statut, "annulee")
        history = list(HistoriqueReservation.objects.filter(reservation=booking).order_by("pk"))
        self.assertEqual([item.nouveau_statut for item in history], ["en_attente", "confirmee", "annulee"])
        self.assertEqual([item.auteur_id for item in history], [winner_id, self.owner.pk, winner_id])
        operation_booking.refresh_from_db()
        self.assertEqual(operation_booking.statut, "terminee")
        self.assertEqual(str(operation_booking.operation.quantite_reelle_kg), "490.50")
        self.assertTrue(Indisponibilite.objects.filter(ligne=self.line, motif="[TEST] Panne Chrome").exists())
        self.assertTrue(self.mill.lignes.filter(nom="[TEST] Ligne Chrome").exists())
        self.assertTrue(get_user_model().objects.filter(username="browser-new-farmer", role="agriculteur").exists())

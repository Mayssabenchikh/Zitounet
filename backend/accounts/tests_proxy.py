"""Vrai HTTP Vite → Django → PostgreSQL : session, Origin, CSRF et réservation."""

from http.cookiejar import CookieJar
import json
from unittest import skipUnless
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener

from django.test import LiveServerTestCase, override_settings

from bookings.models import Reservation
from bookings.tests import BookingFixtures
from core.test_support import FRONTEND_AVAILABLE, vite_server


@skipUnless(FRONTEND_AVAILABLE, "Installer les dépendances frontend pour le test HTTP Vite.")
@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class ViteSessionIntegrationTests(BookingFixtures, LiveServerTestCase):
    host = "127.0.0.1"

    def test_browser_origin_csrf_login_booking_and_logout_through_real_proxy(self):
        self.farmer.set_password("Test-proxy-olives-9138!")
        self.farmer.save(update_fields=["password"])
        browser = build_opener(HTTPCookieProcessor(CookieJar()))

        def call(path, body=None, token=None, request_origin=None):
            headers = {"Accept-Language": "fr", "Origin": request_origin or origin}
            if token:
                headers["X-CSRFToken"] = token
            if body is not None:
                headers["Content-Type"] = "application/json"
            request = Request(origin + path, data=None if body is None else json.dumps(body).encode(), headers=headers)
            try:
                result = browser.open(request, timeout=5)
            except HTTPError as exc:
                result = exc
            with result:
                return result.status, json.load(result)

        with vite_server(self.live_server_url) as origin:
            status, session = call("/api/auth/session/")
            self.assertEqual(status, 200)
            credentials = {"username": self.farmer.username, "password": "Test-proxy-olives-9138!"}
            self.assertEqual(call("/api/auth/connexion/", credentials)[0], 403)
            status, session = call("/api/auth/connexion/", credentials, session["csrfToken"])
            self.assertEqual(status, 200)
            self.assertEqual(session["user"]["id"], self.farmer.pk)
            body = {"ligne_id": self.line.pk, "quantite_kg": "1500", "debut_prevu": self.start.isoformat()}
            self.assertEqual(call("/api/reservations/", body, session["csrfToken"], "http://untrusted.example")[0], 403)
            self.assertFalse(Reservation.objects.exists())
            status, booking = call("/api/reservations/", body, session["csrfToken"])
            self.assertEqual(status, 201)
            self.assertEqual(booking["statut"], "en_attente")
            self.assertEqual(Reservation.objects.get().agriculteur_id, self.farmer.pk)
            self.assertEqual(call("/api/reservations/", body, session["csrfToken"])[0], 409)
            self.assertEqual(call("/api/auth/deconnexion/", {}, session["csrfToken"])[0], 200)
            self.assertEqual(call("/api/reservations/")[0], 403)
            # Le lien de gestion avancée doit rejoindre Django, sans tomber sur le routeur React.
            with browser.open(origin + '/admin/login/', timeout=5) as admin_login:
                self.assertEqual(admin_login.status, 200)
                self.assertIn('csrfmiddlewaretoken', admin_login.read().decode())
            # /administration appartient à React ; un accès direct doit aussi servir son HTML.
            with browser.open(origin + '/administration', timeout=5) as react_page:
                self.assertEqual(react_page.status, 200)
                self.assertIn('<div id="root"></div>', react_page.read().decode())

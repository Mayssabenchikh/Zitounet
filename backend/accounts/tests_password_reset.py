from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from threading import Barrier
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase, override_settings
from django.utils.http import urlsafe_base64_encode
from django.utils.encoding import force_bytes
from rest_framework.test import APIClient

from .password_reset import confirm_password_reset


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
                   ZITOUNET_FRONTEND_URL="https://zitounet.example", PASSWORD_RESET_TIMEOUT=3600,
                   PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class PasswordResetAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = get_user_model().objects.create_user(username="reset-farmer", email="reset@example.test", password="Previous-olives-2847!")
        self.client = APIClient(enforce_csrf_checks=True)
        self.csrf = self.client.get("/api/auth/session/").data["csrfToken"]

    def post(self, path, data, **headers):
        return self.client.post("/api/auth/" + path + "/", data, format="json", HTTP_X_CSRFTOKEN=self.csrf, **headers)

    def credentials(self):
        return {"uid": urlsafe_base64_encode(force_bytes(self.user.pk)), "token": default_token_generator.make_token(self.user),
                "new_password": "Future-olives-57291!", "confirmation": "Future-olives-57291!"}

    def test_request_is_private_generic_and_never_exposes_account_or_link(self):
        get_user_model().objects.create_user(username="disabled", email="disabled@example.test", password="Previous-olives-2847!", is_active=False)
        get_user_model().objects.create_user(username="unusable", email="unusable@example.test")
        responses = [self.post("mot-de-passe-oublie", {"email": email}) for email in
                     ["RESET@example.test", "missing@example.test", "disabled@example.test", "unusable@example.test"]]
        for response in responses:
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response["Cache-Control"], "no-store")
            self.assertEqual(response.data, responses[0].data)
            self.assertEqual(set(response.data), {"message", "delivery"})
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.user.email])
        self.assertIsNone(self.client.get("/api/auth/session/").data["user"])

    @override_settings(ALLOWED_HOSTS=["testserver", "attacker.example"])
    def test_email_uses_configured_origin_and_fragment_not_host_or_query(self):
        self.post("mot-de-passe-oublie", {"email": self.user.email}, HTTP_HOST="attacker.example")
        link = next(line for line in mail.outbox[0].body.splitlines() if line.startswith("https://"))
        parsed = urlsplit(link)
        self.assertEqual(parsed.netloc, "zitounet.example")
        self.assertEqual(parsed.path, "/reinitialiser-mot-de-passe")
        self.assertEqual(parsed.query, "")
        credentials = parse_qs(parsed.fragment)
        self.assertEqual(credentials["uid"], [self.credentials()["uid"]])
        self.assertTrue(default_token_generator.check_token(self.user, credentials["token"][0]))
        self.assertNotIn("attacker.example", mail.outbox[0].body)
        self.assertNotIn("&#x27;", mail.outbox[0].body)
        self.assertEqual(mail.outbox[0].alternatives[0][1], "text/html")
        self.assertIn("Réinitialiser mon mot de passe", mail.outbox[0].alternatives[0][0])
        self.assertIn("#uid=", mail.outbox[0].alternatives[0][0])

    def test_reset_changes_only_password_is_single_use_and_does_not_login(self):
        data = self.credentials()
        response = self.post("reinitialiser-mot-de-passe", data)
        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(data["new_password"]))
        self.assertEqual(self.user.role, "agriculteur")
        self.assertIsNone(self.client.get("/api/auth/session/").data["user"])
        self.assertEqual(self.post("reinitialiser-mot-de-passe", data).status_code, 400)
        old = self.post("connexion", {"username": self.user.username, "password": "Previous-olives-2847!"})
        self.assertEqual(old.status_code, 403)
        new = self.post("connexion", {"username": self.user.username, "password": data["new_password"]})
        self.assertEqual(new.status_code, 200)

    def test_reset_invalidates_preexisting_sessions(self):
        other = APIClient(enforce_csrf_checks=True)
        other.force_login(self.user)
        self.assertEqual(other.get("/api/auth/profil/").status_code, 200)
        self.assertEqual(self.post("reinitialiser-mot-de-passe", self.credentials()).status_code, 200)
        self.assertEqual(other.get("/api/auth/profil/").status_code, 403)

    def test_invalid_expired_and_disabled_links_are_rejected_without_changes(self):
        original = self.user.password
        data = self.credentials()
        with patch.object(default_token_generator, "_now", return_value=datetime.now() - timedelta(hours=2)):
            expired = default_token_generator.make_token(self.user)
        for changes in [{"token": data["token"] + "a"}, {"uid": "bad-uid"}, {"uid": ""},
                        {"uid": urlsafe_base64_encode(b"99999999999999999999999999999999")}, {"token": expired}]:
            with self.subTest(changes=changes):
                self.assertEqual(self.post("reinitialiser-mot-de-passe", {**data, **changes}).status_code, 400)
        self.user.is_active = False
        self.user.save(update_fields=["is_active"])
        self.assertEqual(self.post("reinitialiser-mot-de-passe", data).status_code, 400)
        self.user.refresh_from_db()
        self.assertEqual(self.user.password, original)

    def test_weak_password_mismatch_and_unknown_fields_do_not_consume_token(self):
        data = self.credentials()
        for changes in [{"new_password": "12345678", "confirmation": "12345678"}, {"confirmation": "Different-982!"},
                        {"role": "admin"}, {"email": "another@example.test"}]:
            with self.subTest(changes=changes):
                self.assertEqual(self.post("reinitialiser-mot-de-passe", {**data, **changes}).status_code, 400)
        self.assertEqual(self.post("reinitialiser-mot-de-passe", data).status_code, 200)

    def test_both_anonymous_endpoints_require_csrf_and_validate_input(self):
        for path in ["mot-de-passe-oublie", "reinitialiser-mot-de-passe"]:
            response = self.client.post(f"/api/auth/{path}/", {}, format="json")
            self.assertEqual(response.status_code, 403)
            self.assertEqual(response.json()["errors"][0]["code"], "csrf_failed")
        self.assertEqual(self.post("mot-de-passe-oublie", {"email": "invalid"}).status_code, 400)
        self.assertEqual(self.post("mot-de-passe-oublie", {"email": self.user.email, "uid": "arbitrary"}).status_code, 400)

    def test_request_and_confirmation_are_rate_limited(self):
        for _ in range(5):
            self.assertEqual(self.post("mot-de-passe-oublie", {"email": "missing@example.test"}).status_code, 200)
        response = self.post("mot-de-passe-oublie", {"email": "missing@example.test"})
        self.assertEqual(response.status_code, 429)
        self.assertIn("Retry-After", response)
        for _ in range(20):
            self.assertEqual(self.post("reinitialiser-mot-de-passe", {**self.credentials(), "token": "wrong"}).status_code, 400)
        self.assertEqual(self.post("reinitialiser-mot-de-passe", self.credentials()).status_code, 429)

    def test_mail_delivery_failure_keeps_the_same_public_response(self):
        with patch("django.core.mail.EmailMultiAlternatives.send", side_effect=OSError("SMTP unavailable")):
            with self.assertLogs("django.contrib.auth", level="ERROR"):
                response = self.post("mot-de-passe-oublie", {"email": self.user.email})
        missing = self.post("mot-de-passe-oublie", {"email": "missing@example.test"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, missing.data)
        self.assertNotIn("SMTP", str(response.data))

    def test_request_email_and_invalid_link_are_localized(self):
        messages, subjects, errors = [], [], []
        for language in ["fr", "ar", "en"]:
            response = self.post("mot-de-passe-oublie", {"email": self.user.email}, HTTP_ACCEPT_LANGUAGE=language)
            messages.append(str(response.data["message"]))
            subjects.append(mail.outbox[-1].subject)
            self.assertIn("lang=" + language, mail.outbox[-1].body)
            invalid = self.post("reinitialiser-mot-de-passe", {**self.credentials(), "token": "wrong"}, HTTP_ACCEPT_LANGUAGE=language)
            errors.append(str(invalid.data["errors"][0]["message"]))
        self.assertEqual(len(set(messages)), 3)
        self.assertEqual(len(set(subjects)), 3)
        self.assertEqual(len(set(errors)), 3)


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class PasswordResetConcurrencyTests(TransactionTestCase):
    def test_a_token_cannot_be_consumed_twice_by_concurrent_resets(self):
        user = get_user_model().objects.create_user(username="reset-race", email="race@example.test", password="Original-29184!")
        uid, token = urlsafe_base64_encode(force_bytes(user.pk)), default_token_generator.make_token(user)
        gate = Barrier(2)

        def attempt(index):
            close_old_connections()
            try:
                gate.wait(timeout=10)
                password = f"New-olives-concurrent-{index}-9824!"
                try:
                    confirm_password_reset(uid=uid, token=token, new_password=password, confirmation=password)
                    return password
                except ValidationError:
                    return None
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(attempt, range(2)))
        self.assertEqual(results.count(None), 1)
        user.refresh_from_db()
        self.assertTrue(user.check_password(next(value for value in results if value is not None)))

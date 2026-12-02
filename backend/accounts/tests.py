from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core import mail
from django.core import signing
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from rest_framework.test import APIClient


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"],
                   EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
                   ZITOUNET_FRONTEND_URL="https://zitounet.example", ACCOUNT_ACTIVATION_TIMEOUT=3600)
class AuthenticationAPITests(TestCase):
    def setUp(self):
        cache.clear()
        mail.outbox = []
        self.user = get_user_model().objects.create_user(
            username="auth-farmer", email="auth@example.test", password="Test-olives-94721!",
        )
        self.client = APIClient(enforce_csrf_checks=True)

    def bootstrap(self, client=None):
        client = client or self.client
        response = client.get("/api/auth/session/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "no-store")
        return response.json()["csrfToken"]

    def connect(self, client=None):
        client = client or self.client
        token = self.bootstrap(client)
        return client.post("/api/auth/connexion/", {"username": self.user.username, "password": "Test-olives-94721!"},
                           format="json", HTTP_X_CSRFTOKEN=token)

    def test_bootstrap_is_anonymous_and_contains_csrf_without_private_data(self):
        self.assertTrue(self.bootstrap())
        self.assertIsNone(self.client.get("/api/auth/session/").data["user"])
        self.assertEqual(self.client.get("/api/auth/profil/").status_code, 403)

    def test_login_and_registration_require_csrf_even_anonymously(self):
        for url in ["connexion", "inscription"]:
            response = self.client.post(f"/api/auth/{url}/", {}, format="json")
            self.assertEqual(response.status_code, 403)
            self.assertEqual(response.json()["errors"][0]["code"], "csrf_failed")

    def test_login_rotates_csrf_cookie_and_logout_invalidates_session(self):
        old_token = self.bootstrap()
        response = self.connect()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["user"]["id"], self.user.pk)
        self.assertNotIn("password", str(response.data))
        token = response.data["csrfToken"]
        self.assertNotEqual(token, old_token)
        self.assertTrue(response.cookies["sessionid"]["httponly"])
        self.assertEqual(response.cookies["sessionid"]["samesite"], "Lax")
        self.assertEqual(self.client.post("/api/auth/deconnexion/", {}, format="json").status_code, 403)
        response = self.client.post("/api/auth/deconnexion/", {}, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.data["user"])
        self.assertEqual(self.client.get("/api/auth/profil/").status_code, 403)

    def test_register_hashes_password_and_uses_allowed_role_and_language(self):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post("/api/auth/inscription/", {
                "username": "new-owner", "email": "NEW@example.test", "password": "Sfax-olives-78136!",
                "role": "proprietaire", "preferred_language": "ar",
            }, format="json", HTTP_X_CSRFTOKEN=self.bootstrap())
        self.assertEqual(response.status_code, 201)
        user = get_user_model().objects.get(username="new-owner")
        self.assertTrue(user.check_password("Sfax-olives-78136!"))
        self.assertEqual(user.email, "new@example.test")
        self.assertFalse(user.is_active)
        self.assertEqual(response.data, {"message": "Compte créé. Consultez votre email pour activer votre compte."})
        self.assertIsNone(self.client.get("/api/auth/session/").data["user"])
        self.assertFalse(user.is_staff)
        self.assertNotIn("password", response.content.decode())
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("text/html", mail.outbox[0].alternatives[0][1])
        self.assertNotIn("attacker.example", mail.outbox[0].body)
        fragment = urlsplit(next(line for line in mail.outbox[0].body.splitlines() if "#token=" in line)).fragment
        token = parse_qs(fragment)["token"][0]
        blocked_login = self.client.post("/api/auth/connexion/", {"username": user.username, "password": "Sfax-olives-78136!"},
                                         format="json", HTTP_X_CSRFTOKEN=self.bootstrap())
        self.assertEqual(blocked_login.status_code, 403)
        activated = self.client.post("/api/auth/activation/", {"token": token}, format="json",
                                     HTTP_X_CSRFTOKEN=self.bootstrap())
        self.assertEqual(activated.status_code, 200)
        self.assertTrue(get_user_model().objects.get(pk=user.pk).is_active)
        self.assertEqual(self.client.get("/api/auth/session/").data["user"], None)
        self.assertEqual(self.client.post("/api/auth/activation/", {"token": token}, format="json",
                                          HTTP_X_CSRFTOKEN=self.bootstrap()).status_code, 400)
        connected = self.client.post("/api/auth/connexion/", {"username": user.username, "password": "Sfax-olives-78136!"},
                                     format="json", HTTP_X_CSRFTOKEN=self.bootstrap())
        self.assertEqual(connected.status_code, 200)
        self.assertEqual(connected.data["user"]["preferred_language"], "ar")

    def test_registration_rejects_weak_password_elevation_duplicate_and_invalid_fields(self):
        body = {"username": "new-person", "email": "new@example.test", "password": "Sfax-olives-78136!"}
        for changes in [{"role": "admin"}, {"role": "agent"}, {"is_superuser": True},
                        {"password": "123"}, {"email": "AUTH@example.test"},
                        {"username": self.user.username}, {"preferred_language": "xx"}]:
            with self.subTest(changes=changes):
                cache.clear()
                response = self.client.post("/api/auth/inscription/", {**body, **changes}, format="json",
                                            HTTP_X_CSRFTOKEN=self.bootstrap())
                self.assertEqual(response.status_code, 400)

    def test_profile_csrf_and_readonly_role_are_enforced(self):
        token = self.connect().data["csrfToken"]
        self.assertEqual(self.client.patch("/api/auth/profil/", {"first_name": "Test"}, format="json").status_code, 403)
        self.assertEqual(self.client.patch("/api/auth/profil/", {"role": "admin"}, format="json",
                                           HTTP_X_CSRFTOKEN=token).status_code, 400)
        response = self.client.patch("/api/auth/profil/", {"preferred_language": "en", "phone_number": "+21612345678"},
                                     format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.preferred_language, "en")
        self.assertEqual(self.user.role, "agriculteur")

    def test_inactive_user_cannot_login_or_keep_session(self):
        self.connect()
        self.user.is_active = False
        self.user.save()
        self.assertEqual(self.client.get("/api/auth/profil/").status_code, 403)
        self.assertEqual(self.connect().status_code, 403)

    def test_password_change_keeps_current_session_and_invalidates_other_session(self):
        other = APIClient(enforce_csrf_checks=True)
        self.connect(other)
        token = self.connect().data["csrfToken"]
        response = self.client.post("/api/auth/mot-de-passe/", {
            "current_password": "Test-olives-94721!", "new_password": "New-test-olives-51289!",
        }, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/profil/").status_code, 200)
        self.assertEqual(other.get("/api/auth/profil/").status_code, 403)

    def test_login_failure_is_localized_and_rate_limited(self):
        messages = []
        for lang in ["fr", "ar", "en"]:
            response = self.client.post("/api/auth/connexion/", {"username": "unknown", "password": "wrong"},
                format="json", HTTP_X_CSRFTOKEN=self.bootstrap(), HTTP_ACCEPT_LANGUAGE=lang)
            self.assertEqual(response.status_code, 403)
            messages.append(str(response.data["errors"]["message"]))
        self.assertEqual(len(set(messages)), 3)
        for _ in range(8):
            response = self.client.post("/api/auth/connexion/", {"username": "unknown", "password": "wrong"},
                format="json", HTTP_X_CSRFTOKEN=self.bootstrap())
        self.assertEqual(response.status_code, 429)
        self.assertIn("Retry-After", response)

    def test_user_directory_requires_admin_and_never_includes_passwords(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.get("/api/auth/utilisateurs/").status_code, 403)
        self.user.role = "admin"
        self.user.save()
        other = get_user_model().objects.create_user(
            username="listed-user", email="listed@example.test", password="Admin-create-94721!",
        )
        response = self.client.get("/api/auth/utilisateurs/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["id"], other.pk)
        self.assertNotIn(self.user.pk, [row["id"] for row in response.data["results"]])
        self.assertNotIn("password", response.content.decode())

    def test_admin_can_create_user_with_any_role(self):
        self.user.role = "admin"
        self.user.save(update_fields=["role"])
        self.client.force_authenticate(self.user)
        for role in ["agriculteur", "proprietaire", "agent", "admin"]:
            response = self.client.post("/api/auth/utilisateurs/", {
                "username": f"created-{role}",
                "email": f"created-{role}@example.test",
                "password": "Admin-create-94721!",
                "role": role,
                "first_name": "Créé",
                "last_name": role.title(),
            }, format="json")
            self.assertEqual(response.status_code, 201, response.data)
            self.assertEqual(response.data["role"], role)
            self.assertNotIn("password", response.data)
            created = get_user_model().objects.get(username=f"created-{role}")
            self.assertEqual(created.role, role)
            self.assertTrue(created.is_active)

    def test_non_admin_cannot_create_user_via_directory(self):
        self.client.force_authenticate(self.user)
        response = self.client.post("/api/auth/utilisateurs/", {
            "username": "blocked-user",
            "email": "blocked@example.test",
            "password": "Admin-create-94721!",
            "role": "agent",
        }, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(get_user_model().objects.filter(username="blocked-user").exists())

    def test_admin_can_deactivate_reactivate_and_delete_users(self):
        self.user.role = "admin"
        self.user.save(update_fields=["role"])
        self.client.force_authenticate(self.user)
        target = get_user_model().objects.create_user(
            username="to-archive", email="to-archive@example.test", password="Admin-create-94721!",
            role="agent",
        )
        deactivated = self.client.post(f"/api/auth/utilisateurs/{target.pk}/desactiver/", {}, format="json")
        self.assertEqual(deactivated.status_code, 200)
        self.assertFalse(deactivated.data["is_active"])
        self.assertEqual(self.client.get("/api/auth/utilisateurs/").data["count"], 0)
        self.assertEqual(self.client.get("/api/auth/utilisateurs/?archives=true").data["count"], 1)
        reactivated = self.client.post(f"/api/auth/utilisateurs/{target.pk}/reactiver/", {}, format="json")
        self.assertEqual(reactivated.status_code, 200)
        self.assertTrue(reactivated.data["is_active"])
        self.client.post(f"/api/auth/utilisateurs/{target.pk}/desactiver/", {}, format="json")
        deleted = self.client.post(f"/api/auth/utilisateurs/{target.pk}/supprimer/", {}, format="json")
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(get_user_model().objects.filter(pk=target.pk).exists())
        self.assertEqual(self.client.post(f"/api/auth/utilisateurs/{self.user.pk}/desactiver/", {}, format="json").status_code, 400)

    def test_staff_flag_does_not_grant_business_admin_and_superuser_does(self):
        self.client.force_authenticate(self.user)
        self.user.is_staff = True
        self.user.save(update_fields=["is_staff"])
        profile = self.client.get("/api/auth/profil/").data
        self.assertTrue(profile["can_access_admin"])
        self.assertFalse(profile["is_administrator"])
        self.assertEqual(self.client.get("/api/auth/utilisateurs/").status_code, 403)
        self.assertEqual(self.client.get("/api/predictions/etat/").status_code, 403)
        self.user.is_superuser = True
        self.user.save(update_fields=["is_superuser"])
        self.assertTrue(self.client.get("/api/auth/profil/").data["is_administrator"])
        self.assertEqual(self.client.get("/api/auth/utilisateurs/").status_code, 200)

    def test_registration_preserves_profile_fields_and_never_accepts_privilege_flags(self):
        data = {"username": "new-profile", "email": "new-profile@example.test", "password": "Olives-profile-2918!",
                "first_name": "Test", "last_name": "Agriculteur", "phone_number": "+21600000000", "preferred_language": "ar"}
        token = self.bootstrap()
        for field in ["is_staff", "is_superuser", "is_administrator"]:
            response = self.client.post("/api/auth/inscription/", {**data, field: True}, format="json", HTTP_X_CSRFTOKEN=token)
            self.assertEqual(response.status_code, 400)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post("/api/auth/inscription/", data, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 201)
        user = get_user_model().objects.get(username="new-profile")
        self.assertEqual(user.first_name, "Test")
        self.assertEqual(user.phone_number, "+21600000000")
        self.assertEqual(user.preferred_language, "ar")
        self.assertFalse(user.is_active)

    def test_activation_resend_is_generic_and_only_sends_for_pending_accounts(self):
        pending = get_user_model().objects.create_user(username="pending", email="pending@example.test",
                                                       password="Pending-olives-721!", is_active=False)
        with self.captureOnCommitCallbacks(execute=True):
            responses = [self.client.post("/api/auth/activation/renvoyer/", {"email": email}, format="json",
                                          HTTP_X_CSRFTOKEN=self.bootstrap())
                         for email in ["PENDING@example.test", "missing@example.test", self.user.email]]
        self.assertTrue(all(response.status_code == 200 for response in responses))
        self.assertEqual(responses[0].data, responses[1].data)
        self.assertEqual(responses[1].data, responses[2].data)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [pending.email])

    def test_database_rejects_case_variant_duplicate_email(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            get_user_model().objects.create_user(username="case-duplicate", email="AUTH@EXAMPLE.TEST",
                                                 password="Case-olives-721!")

    def test_activation_token_expiration_and_invalid_payload_are_rejected(self):
        from .activation import activation_token

        pending = get_user_model().objects.create_user(username="expired-pending", email="expired@example.test",
                                                       password="Expired-olives-721!", is_active=False)
        with override_settings(ACCOUNT_ACTIVATION_TIMEOUT=1):
            with patch("django.core.signing.time.time", return_value=1000):
                expired = activation_token(pending)
            with patch("django.core.signing.time.time", return_value=1002):
                response = self.client.post("/api/auth/activation/", {"token": expired}, format="json",
                                            HTTP_X_CSRFTOKEN=self.bootstrap())
        self.assertEqual(response.status_code, 400)
        self.assertFalse(get_user_model().objects.get(pk=pending.pk).is_active)

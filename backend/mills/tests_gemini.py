from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from mills.gemini import enrichir_recommandations


class GeminiEnrichmentTests(SimpleTestCase):
    def test_skips_without_api_key(self):
        items = [{"rang": 1, "motif": "ok"}]
        with override_settings(GEMINI_API_KEY=""):
            meta = enrichir_recommandations(items, quantite_kg="1000", debut_prevu="2027-01-01T08:00:00Z")
        self.assertEqual(meta, {})
        self.assertNotIn("explication_ia", items[0])

    def test_soft_fails_on_network_error(self):
        items = [{"rang": 1, "huilerie": {"id": 1, "nom": "A", "gouvernorat": "Sfax", "distance_km": 2},
                  "debut_prevu": "2027-01-01T08:00:00Z", "attente_minutes": 0,
                  "duree_minutes": 60, "capacite_kg_h": 1000, "motif": "ok"}]
        with override_settings(GEMINI_API_KEY="test-key", GEMINI_MODEL="gemini-2.0-flash"):
            with patch("mills.gemini.urllib.request.urlopen", side_effect=TimeoutError("timeout")):
                meta = enrichir_recommandations(items, quantite_kg="1000", debut_prevu="2027-01-01T08:00:00Z")
        self.assertEqual(meta, {})
        self.assertNotIn("explication_ia", items[0])

    def test_applies_ranked_explanations(self):
        items = [{"rang": 1, "huilerie": {"id": 1, "nom": "A", "gouvernorat": "Sfax", "distance_km": 2},
                  "debut_prevu": "2027-01-01T08:00:00Z", "attente_minutes": 0,
                  "duree_minutes": 60, "capacite_kg_h": 1000, "motif": "ok"}]
        payload = {
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": '{"resume":"Résumé utile.","explications":[{"rang":1,"texte":"Plus proche."}]}'
                    }]
                }
            }]
        }

        class FakeResponse:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                import json
                return json.dumps(payload).encode("utf-8")

        with override_settings(GEMINI_API_KEY="test-key", GEMINI_MODEL="gemini-2.0-flash"):
            with patch("mills.gemini.urllib.request.urlopen", return_value=FakeResponse()):
                meta = enrichir_recommandations(items, quantite_kg="1000", debut_prevu="2027-01-01T08:00:00Z")
        self.assertEqual(meta, {"resume_ia": "Résumé utile."})
        self.assertEqual(items[0]["explication_ia"], "Plus proche.")

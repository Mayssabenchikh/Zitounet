"""Contrats que SQLite ne peut pas valider et cohérence des migrations livrées."""

from django.apps import apps
from django.db import connection
from django.db.migrations.autodetector import MigrationAutodetector
from django.db.migrations.loader import MigrationLoader
from django.db.migrations.state import ProjectState
from django.test import TestCase
from django.utils import translation


class DatabaseContractTests(TestCase):
    @translation.override(None)
    def test_models_match_migrations_without_pending_schema_changes(self):
        loader = MigrationLoader(connection)
        changes = MigrationAutodetector(loader.project_state(), ProjectState.from_apps(apps)).changes(graph=loader.graph)
        self.assertEqual(changes, {}, "Une modification de modèle doit être livrée avec sa migration.")
        self.assertEqual(set(loader.applied_migrations), set(loader.graph.nodes))

    def test_postgis_btree_gist_and_validated_exclusion_are_installed(self):
        self.assertEqual(connection.vendor, "postgresql")
        with connection.cursor() as cursor:
            cursor.execute("SELECT extname FROM pg_extension WHERE extname IN ('postgis', 'btree_gist')")
            self.assertEqual({row[0] for row in cursor.fetchall()}, {"postgis", "btree_gist"})
            cursor.execute("""
                SELECT contype, convalidated, pg_get_constraintdef(oid)
                FROM pg_constraint
                WHERE conrelid = 'bookings_reservation'::regclass AND conname = 'booking_line_no_overlap'
            """)
            kind, validated, definition = cursor.fetchone()
        self.assertEqual(kind, "x")
        self.assertTrue(validated)
        self.assertIn("EXCLUDE USING gist", definition)
        self.assertIn("ligne_id WITH =", definition)
        self.assertIn("WITH &&", definition)

import inspect
import json
import re

from django.test import SimpleTestCase
from django.urls import resolve

from .schema import build_schema


class OpenAPIContractTests(SimpleTestCase):
    def test_schema_is_public_json_and_has_no_personal_data(self):
        response = self.client.get('/api/schema/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['openapi'], '3.0.3')
        self.assertNotIn('password_hash', response.content.decode())

    def test_all_documented_routes_resolve_with_compatible_handlers(self):
        schema = build_schema()
        json.dumps(schema)
        self.assertGreater(len(schema['paths']), 30)
        identifiers = set()
        for path, operations in schema['paths'].items():
            url = re.sub(r'\{\w+\}', '1', path)
            match = resolve(url)
            for method, operation in operations.items():
                with self.subTest(path=path, method=method):
                    cls = match.func.cls
                    self.assertIn(method, cls.http_method_names)
                    inspect.signature(getattr(cls, method)).bind(None, None, **match.kwargs)
                    self.assertNotIn(operation['operationId'], identifiers)
                    identifiers.add(operation['operationId'])

    def test_sensitive_writes_require_csrf_and_input_cannot_select_farmer_or_status(self):
        schema = build_schema()
        operation = schema['paths']['/api/reservations/']['post']
        self.assertTrue(operation['security'])
        self.assertTrue(any(p['name'] == 'X-CSRFToken' and p['required'] for p in operation['parameters']))
        body = operation['requestBody']['content']['application/json']['schema']
        self.assertEqual(set(body['required']), {'ligne_id', 'quantite_kg', 'debut_prevu'})
        self.assertFalse(body['additionalProperties'])
        self.assertNotIn('statut', body['properties'])

    def test_notification_unread_filter_is_documented_as_a_query_parameter(self):
        schema = build_schema()
        params = schema['paths']['/api/notifications/']['get']['parameters']
        unread = next(parameter for parameter in params if parameter['name'] == 'non_lues')
        self.assertEqual(unread['in'], 'query')
        self.assertEqual(unread['schema']['type'], 'boolean')

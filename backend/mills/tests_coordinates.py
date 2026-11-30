from decimal import Decimal

from django.core.exceptions import ValidationError
from django.test import SimpleTestCase
from django.utils import translation

from .coordinates import valider_coordonnees, valider_rayon


class CoordinateValidationTests(SimpleTestCase):
    def test_sfax_and_explicit_longitude_latitude_order(self):
        self.assertEqual(valider_coordonnees(longitude="10.76", latitude=Decimal("34.74")),
                         (10.76, 34.74))

    def test_world_bounds_and_zero_are_valid(self):
        for lon, lat in [(-180, -90), (180, 90), (0, 0)]:
            with self.subTest(lon=lon, lat=lat):
                self.assertEqual(valider_coordonnees(longitude=lon, latitude=lat), (lon, lat))

    def test_invalid_and_nonfinite_coordinates(self):
        for value in [True, None, [], {}, "", "abc", "NaN", "Infinity", float("-inf"), 10**400]:
            for field in ["longitude", "latitude"]:
                values = {"longitude": 10.76, "latitude": 34.74, field: value}
                with self.subTest(field=field, value=str(value)), self.assertRaises(ValidationError) as caught:
                    valider_coordonnees(**values)
                self.assertEqual(caught.exception.code, "invalid_coordinates")

    def test_out_of_range_is_rejected_without_wrapping(self):
        for lon, lat in [(180.01, 0), (-180.01, 0), (0, 90.01), (0, -90.01)]:
            with self.subTest(lon=lon, lat=lat), self.assertRaises(ValidationError):
                valider_coordonnees(longitude=lon, latitude=lat)

    def test_radius_limits_and_units_in_kilometers(self):
        self.assertEqual(valider_rayon("50"), 50.0)
        self.assertEqual(valider_rayon(500), 500.0)
        self.assertEqual(valider_rayon(0.25), 0.25)
        for value in [0, -1, 500.01, None, True, "NaN", "Infinity", "abc", []]:
            with self.subTest(value=value), self.assertRaises(ValidationError) as caught:
                valider_rayon(value)
            self.assertEqual(caught.exception.code, "invalid_radius")

    def test_error_codes_do_not_depend_on_language(self):
        for language in ["fr", "ar", "en"]:
            with self.subTest(language=language), translation.override(language):
                with self.assertRaises(ValidationError) as caught:
                    valider_coordonnees(longitude=200, latitude=34)
                self.assertEqual(caught.exception.code, "invalid_coordinates")

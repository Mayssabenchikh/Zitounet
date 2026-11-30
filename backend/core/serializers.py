from collections.abc import Mapping

from django.utils.translation import gettext as _
from rest_framework import serializers


class StrictInputMixin:
    """Refuser les champs inconnus ou en lecture seule plutôt que les ignorer."""

    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            allowed = {name for name, field in self.fields.items() if not field.read_only}
            if set(data) - allowed:
                raise serializers.ValidationError(
                    {"non_field_errors": [_("Certains champs ne sont pas modifiables par cette action.")]},
                    code="invalid_fields",
                )
        return super().to_internal_value(data)


class InputSerializer(StrictInputMixin, serializers.Serializer):
    pass

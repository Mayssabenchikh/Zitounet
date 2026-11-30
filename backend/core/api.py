from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import Http404
from django.http import JsonResponse
from django.utils.translation import gettext as _
from rest_framework.exceptions import APIException, ErrorDetail, NotFound, PermissionDenied, ValidationError
from rest_framework.views import exception_handler as drf_exception_handler


def exception_handler(exception, context):
    """Messages localisés et codes stables, y compris pour les services Django."""
    if isinstance(exception, Http404):
        exception = NotFound()
    elif isinstance(exception, DjangoPermissionDenied):
        exception = PermissionDenied()
    elif isinstance(exception, DjangoValidationError):
        if hasattr(exception, "error_dict"):
            details = {
                field: [ErrorDetail(message, code="invalid") for message in messages]
                for field, messages in exception.message_dict.items()
            }
        else:
            details = [
                ErrorDetail(item.messages[0], code=item.code or "invalid")
                for item in exception.error_list
            ]
        code = getattr(exception, "code", None)
        if code == "slot_conflict":
            exception = APIException(details)
            exception.status_code = 409
        elif code == "permission_denied":
            exception = PermissionDenied(details)
        elif code in {"mill_not_found", "line_not_found", "booking_not_found", "opening_not_found",
                      "incident_not_found", "notification_not_found", "member_not_found", "operation_not_found"}:
            exception = NotFound(details)
        else:
            exception = ValidationError(details)
    response = drf_exception_handler(exception, context)
    if response is not None:
        response.data = {"errors": exception.get_full_details()}
    return response


def csrf_failure(request, reason=""):
    """JSON pour l'API ; page HTML pour les formulaires MVT."""
    accepts = request.headers.get("Accept", "")
    wants_json = (
        request.path.startswith("/api/")
        or "application/json" in accepts
        or request.content_type == "application/json"
    )
    if wants_json:
        response = JsonResponse({"errors": [{"message": _("La vérification de sécurité a échoué. Rechargez la session et réessayez."),
                                             "code": "csrf_failed"}]}, status=403)
        response["Cache-Control"] = "no-store"
        return response
    from django.shortcuts import render
    return render(request, "403_csrf.html", status=403)

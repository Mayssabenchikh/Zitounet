from rest_framework.pagination import PageNumberPagination
from rest_framework.views import APIView


class PrivateAPIView(APIView):
    """Les réponses privées ne doivent pas être conservées par un cache partagé."""

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


def paginated(request, queryset, serializer):
    pagination = PageNumberPagination()
    rows = pagination.paginate_queryset(queryset, request)
    return pagination.get_paginated_response(serializer(rows, many=True, context={"request": request}).data)


def validated(serializer, request, **kwargs):
    data = serializer(data=request.data, **kwargs)
    data.is_valid(raise_exception=True)
    return data.validated_data

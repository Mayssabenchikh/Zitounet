from rest_framework.response import Response

from core.views import PrivateAPIView, validated
from .serializers import QualificationSerializer
from .services import etat_predictions, qualifier_operation


class PredictionStatusView(PrivateAPIView):
    def get(self, request):
        return Response(etat_predictions(utilisateur=request.user))


class QualificationView(PrivateAPIView):
    def post(self, request, pk):
        operation = qualifier_operation(auteur=request.user, operation_id=pk,
                                       **validated(QualificationSerializer, request))
        return Response({"operation_id": operation.pk, "origine_donnees": operation.origine_donnees,
                         "qualifie_le": operation.qualifie_le, "qualifie_par_id": operation.qualifie_par_id})

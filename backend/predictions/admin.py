from django.contrib import admin

from .models import EvaluationDuree, QualificationOperation


@admin.register(EvaluationDuree)
class EvaluationDureeAdmin(admin.ModelAdmin):
    list_display = ("version", "source", "statut", "algorithme", "created_at")
    list_filter = ("source", "statut")
    readonly_fields = ("version", "created_at", "rapport", "artefact")


@admin.register(QualificationOperation)
class QualificationOperationAdmin(admin.ModelAdmin):
    list_display = ("pk", "operation", "auteur", "ancienne_origine", "nouvelle_origine", "created_at")
    raw_id_fields = ("operation", "auteur")
    readonly_fields = ("created_at",)

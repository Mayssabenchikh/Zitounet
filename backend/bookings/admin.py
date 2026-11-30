from django.contrib import admin

from .models import HistoriqueReservation, NotificationReservation, OperationTrituration, Reservation


class HistoriqueInline(admin.TabularInline):
    model = HistoriqueReservation
    extra = 0
    readonly_fields = (
        "auteur", "ancien_statut", "nouveau_statut", "ancien_debut_prevu", "ancien_fin_prevue",
        "nouveau_debut_prevu", "nouveau_fin_prevue", "ancienne_ligne", "nouvelle_ligne", "motif", "created_at",
    )
    can_delete = False


@admin.register(Reservation)
class ReservationAdmin(admin.ModelAdmin):
    list_display = (
        "pk", "agriculteur", "ligne", "statut", "quantite_estimee_kg",
        "debut_prevu", "fin_prevue", "origine_donnees",
    )
    list_filter = ("statut", "origine_donnees")
    search_fields = ("agriculteur__username", "ligne__huilerie__nom", "ligne__nom")
    raw_id_fields = ("agriculteur", "ligne")
    inlines = [HistoriqueInline]
    readonly_fields = ("created_at", "updated_at")


@admin.register(HistoriqueReservation)
class HistoriqueReservationAdmin(admin.ModelAdmin):
    list_display = ("reservation", "ancien_statut", "nouveau_statut", "auteur", "created_at")
    list_filter = ("nouveau_statut",)
    raw_id_fields = ("reservation", "auteur", "ancienne_ligne", "nouvelle_ligne")
    readonly_fields = ("created_at",)


@admin.register(OperationTrituration)
class OperationTriturationAdmin(admin.ModelAdmin):
    list_display = (
        "pk", "reservation", "agent", "quantite_reelle_kg", "debut_reel", "fin_reelle", "origine_donnees",
    )
    list_filter = ("origine_donnees",)
    raw_id_fields = ("reservation", "agent", "qualifie_par")


@admin.register(NotificationReservation)
class NotificationReservationAdmin(admin.ModelAdmin):
    list_display = ("pk", "destinataire", "code", "reservation", "lu_le", "created_at")
    list_filter = ("code",)
    raw_id_fields = ("destinataire", "reservation", "indisponibilite")
    readonly_fields = ("created_at",)

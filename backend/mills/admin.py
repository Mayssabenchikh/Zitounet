from django.contrib import admin

from .models import Huilerie, HuilerieMembre, Indisponibilite, LigneTrituration, PlageOuverture


class LigneInline(admin.TabularInline):
    model = LigneTrituration
    extra = 0


class MembreInline(admin.TabularInline):
    model = HuilerieMembre
    extra = 0


@admin.register(Huilerie)
class HuilerieAdmin(admin.ModelAdmin):
    list_display = ("nom", "gouvernorat", "statut", "proprietaire", "origine_donnees", "created_at")
    list_filter = ("statut", "gouvernorat", "origine_donnees")
    search_fields = ("nom", "adresse", "gouvernorat", "telephone")
    raw_id_fields = ("proprietaire",)
    fields = ("nom", "adresse", "gouvernorat", "telephone", "photo", "statut", "proprietaire",
              "origine_donnees", "position", "archivee_le", "created_at")
    readonly_fields = ("created_at",)
    inlines = [LigneInline, MembreInline]


@admin.register(LigneTrituration)
class LigneTriturationAdmin(admin.ModelAdmin):
    list_display = ("nom", "huilerie", "capacite_kg_h", "tampon_minutes", "active")
    list_filter = ("active",)
    search_fields = ("nom", "huilerie__nom")
    raw_id_fields = ("huilerie",)


@admin.register(HuilerieMembre)
class HuilerieMembreAdmin(admin.ModelAdmin):
    list_display = ("utilisateur", "huilerie", "role_local", "active", "peut_signaler_panne")
    list_filter = ("role_local", "active")
    raw_id_fields = ("huilerie", "utilisateur")


@admin.register(PlageOuverture)
class PlageOuvertureAdmin(admin.ModelAdmin):
    list_display = ("huilerie", "debut", "fin", "statut", "active")
    list_filter = ("statut", "active")
    raw_id_fields = ("huilerie",)


@admin.register(Indisponibilite)
class IndisponibiliteAdmin(admin.ModelAdmin):
    list_display = ("ligne", "nature", "debut", "fin", "annulee", "resolue_le")
    list_filter = ("nature", "annulee")
    raw_id_fields = ("ligne", "declaree_par", "cloturee_par")

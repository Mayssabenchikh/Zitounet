from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from .models import User


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    add_fieldsets = UserAdmin.add_fieldsets + (
        ("ZitouNet", {"fields": ("email", "role", "phone_number", "preferred_language")}),
    )
    fieldsets = UserAdmin.fieldsets + (
        ("ZitouNet", {
            "fields": ("role", "phone_number", "preferred_language")
        }),
    )

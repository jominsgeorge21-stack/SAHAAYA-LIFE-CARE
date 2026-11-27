from django.contrib import admin
from .models import AssistantProfile


@admin.register(AssistantProfile)
class AssistantProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "experience", "approval_status", "is_accepting_bookings", "updated_at")
    list_filter = ("approval_status", "is_accepting_bookings")
    search_fields = ("user__full_name", "user__email", "user__location")

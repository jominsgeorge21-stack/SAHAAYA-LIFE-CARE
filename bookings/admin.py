from django.contrib import admin
from .models import Booking


@admin.register(Booking)
class BookingAdmin(admin.ModelAdmin):
    list_display = (
        "booking_id",
        "customer",
        "assistant",
        "service_category",
        "booking_date",
        "status",
    )
    list_filter = ("status", "service_category", "booking_date")
    search_fields = ("booking_id", "customer__full_name", "customer__email", "location")

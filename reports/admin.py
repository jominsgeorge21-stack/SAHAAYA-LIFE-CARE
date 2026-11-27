from django.contrib import admin
from .models import ReportLog


@admin.register(ReportLog)
class ReportLogAdmin(admin.ModelAdmin):
    list_display = ("generated_by", "report_role", "report_scope", "output_format", "record_count", "generated_at")
    list_filter = ("report_role", "report_scope", "output_format")

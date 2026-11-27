"""Audit model tracking generated reports."""

from django.conf import settings
from django.db import models


class ReportLog(models.Model):
    """Records when authenticated users generate JSON or PDF reports."""

    generated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="generated_reports",
    )
    report_role = models.CharField(max_length=20)
    report_scope = models.CharField(max_length=40, default="bookings")
    output_format = models.CharField(max_length=10, default="pdf")
    record_count = models.PositiveIntegerField(default=0)
    generated_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-generated_at"]

    def __str__(self):
        return f"{self.report_role}:{self.report_scope} ({self.output_format}) by {self.generated_by.email}"

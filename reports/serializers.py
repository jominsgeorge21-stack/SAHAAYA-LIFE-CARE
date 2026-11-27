"""Serializers for report audit entries."""

from rest_framework import serializers
from .models import ReportLog


class ReportLogSerializer(serializers.ModelSerializer):
    generated_by_email = serializers.EmailField(source="generated_by.email", read_only=True)

    class Meta:
        model = ReportLog
        fields = [
            "id",
            "generated_by_email",
            "report_role",
            "report_scope",
            "output_format",
            "record_count",
            "generated_at",
        ]

"""Serializers for notifications, feedback, activity logs, and platform settings."""

from rest_framework import serializers
from .models import ActivityLog, Feedback, Notification, PlatformSettings


class NotificationSerializer(serializers.ModelSerializer):
    booking_id = serializers.CharField(source="booking.booking_id", read_only=True, default=None)

    class Meta:
        model = Notification
        fields = [
            "id",
            "title",
            "message",
            "notification_type",
            "booking_id",
            "is_read",
            "created_at",
        ]
        read_only_fields = ["id", "title", "message", "notification_type", "booking_id", "created_at"]


class FeedbackCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Feedback
        fields = ["sender_name", "sender_email", "topic", "message"]

    def validate_sender_name(self, value):
        if len(value.strip()) < 2:
            raise serializers.ValidationError("Enter your full name (at least 2 characters).")
        return value.strip()

    def validate_message(self, value):
        if len(value.strip()) < 10:
            raise serializers.ValidationError("Message must be at least 10 characters long.")
        return value.strip()


class FeedbackAdminSerializer(serializers.ModelSerializer):
    class Meta:
        model = Feedback
        fields = [
            "id",
            "feedback_id",
            "sender_name",
            "sender_email",
            "topic",
            "message",
            "status",
            "created_at",
        ]
        read_only_fields = ["id", "feedback_id", "sender_name", "sender_email", "topic", "message", "created_at"]


class ActivityLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = ActivityLog
        fields = ["id", "category", "actor", "action", "details", "created_at"]


class PlatformSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlatformSettings
        fields = [
            "require_assistant_approval",
            "enable_activity_log",
            "admin_notifications",
            "updated_at",
        ]
        read_only_fields = ["updated_at"]

"""Models for notifications, customer feedback, platform activity log, and settings."""

from django.conf import settings
from django.db import models
from django.utils import timezone


class PlatformSettings(models.Model):
    """Singleton platform governance configuration controlled by Admin."""

    require_assistant_approval = models.BooleanField(default=False)
    enable_activity_log = models.BooleanField(default=True)
    admin_notifications = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def get_solo(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def __str__(self):
        return "SAHAAYA Platform Settings"


class Notification(models.Model):
    """Persistent user notifications tracking read/unread status."""

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    title = models.CharField(max_length=150)
    message = models.TextField()
    notification_type = models.CharField(max_length=40, default="booking")
    booking = models.ForeignKey(
        "bookings.Booking",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="notifications",
    )
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.recipient.email}: {self.title}"


class Feedback(models.Model):
    """Stores customer inquiries and feedback submitted on the website."""

    STATUS_OPEN = "Open"
    STATUS_REVIEWED = "Reviewed"
    STATUS_RESOLVED = "Resolved"

    STATUS_CHOICES = [
        (STATUS_OPEN, "Open"),
        (STATUS_REVIEWED, "Reviewed"),
        (STATUS_RESOLVED, "Resolved"),
    ]

    feedback_id = models.CharField(max_length=24, unique=True, editable=False)
    sender_name = models.CharField(max_length=120)
    sender_email = models.EmailField()
    topic = models.CharField(max_length=100, default="General Support")
    message = models.TextField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_OPEN)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        if not self.feedback_id:
            stamp = timezone.localtime().strftime("%y%m%d%H%M%S")
            suffix = Feedback.objects.count() + 1
            self.feedback_id = f"FB-{stamp}-{suffix:03d}"
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.feedback_id} ({self.status})"


class ActivityLog(models.Model):
    """Chronological audit log for registrations, approvals, bookings, and feedback."""

    category = models.CharField(max_length=40, default="System")
    actor = models.CharField(max_length=150)
    action = models.CharField(max_length=150)
    details = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"[{self.category}] {self.actor}: {self.action}"

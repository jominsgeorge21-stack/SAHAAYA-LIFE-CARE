"""Personal Assistant profile model linked 1:1 with accounts.User."""

from django.conf import settings
from django.db import models


class AssistantProfile(models.Model):
    """Stores services offered, experience, availability, and admin approval status."""

    STATUS_PENDING = "Pending"
    STATUS_APPROVED = "Approved"
    STATUS_REJECTED = "Rejected"

    APPROVAL_CHOICES = [
        (STATUS_PENDING, "Pending"),
        (STATUS_APPROVED, "Approved"),
        (STATUS_REJECTED, "Rejected"),
    ]

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="assistant_profile",
    )
    services = models.JSONField(default=list)
    experience = models.CharField(max_length=80)
    availability = models.JSONField(default=list)
    availability_note = models.TextField(blank=True)
    is_accepting_bookings = models.BooleanField(default=True)
    filter_by_offered_services = models.BooleanField(default=False)
    booking_notifications = models.BooleanField(default=True)
    approval_status = models.CharField(
        max_length=20,
        choices=APPROVAL_CHOICES,
        default=STATUS_PENDING,
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reviewed_assistants",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-user__date_joined"]

    def __str__(self):
        return f"{self.user.full_name} ({self.approval_status})"

"""Booking model with unique ID generation and status lifecycle."""

import secrets
from django.conf import settings
from django.db import models
from django.utils import timezone


class Booking(models.Model):
    """Represents a personal assistant booking request and its lifecycle."""

    STATUS_PENDING = "Pending"
    STATUS_ACCEPTED = "Accepted"
    STATUS_REJECTED = "Rejected"
    STATUS_CANCELLED = "Cancelled"
    STATUS_COMPLETED = "Completed"

    STATUS_CHOICES = [
        (STATUS_PENDING, "Pending"),
        (STATUS_ACCEPTED, "Accepted"),
        (STATUS_REJECTED, "Rejected"),
        (STATUS_CANCELLED, "Cancelled"),
        (STATUS_COMPLETED, "Completed"),
    ]

    booking_id = models.CharField(max_length=32, unique=True, editable=False)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="customer_bookings",
    )
    assistant = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assistant_bookings",
    )
    rejected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="rejected_bookings",
    )
    service_category = models.CharField(max_length=100)
    booking_date = models.DateField()
    booking_time = models.CharField(max_length=40)
    duration = models.CharField(max_length=40, default="2 Hours")
    location = models.CharField(max_length=200)
    additional_requirements = models.TextField()
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=STATUS_PENDING,
    )

    created_at = models.DateTimeField(auto_now_add=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    @classmethod
    def generate_unique_id(cls):
        date_part = timezone.localdate().strftime("%Y%m%d")
        for _ in range(25):
            token = secrets.token_hex(2).upper()
            candidate = f"SAH-{date_part}-{token}"
            if not cls.objects.filter(booking_id=candidate).exists():
                return candidate
        return f"SAH-{date_part}-{secrets.token_hex(4).upper()}"

    def save(self, *args, **kwargs):
        if not self.booking_id:
            self.booking_id = self.generate_unique_id()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.booking_id} ({self.service_category} — {self.status})"

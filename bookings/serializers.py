"""Serializers enforcing booking input validation, date checks, and strict contact privacy."""

import re
from datetime import datetime
from urllib.parse import quote
from django.utils import timezone
from rest_framework import serializers

from accounts.models import User
from accounts.serializers import VALID_SERVICES
from assistants.models import AssistantProfile
from notifications.models import PlatformSettings
from .models import Booking


def format_display_time(time_str):
    if re.match(r"^\d{2}:\d{2}$", time_str or ""):
        parsed = datetime.strptime(time_str, "%H:%M")
        return parsed.strftime("%I:%M %p").lstrip("0")
    return (time_str or "").strip()


def build_contact_links_payload(booking):
    """
    Returns dynamic WhatsApp, SMS, and Call links ONLY after booking acceptance.
    Returns None for Pending, Rejected, or Cancelled bookings.
    """
    if booking.status not in {Booking.STATUS_ACCEPTED, Booking.STATUS_COMPLETED}:
        return None
    if not booking.assistant:
        return None

    raw_phone = (booking.assistant.phone or "").strip()
    dial_digits = re.sub(r"[^\d+]", "", raw_phone)
    wa_digits = re.sub(r"\D", "", raw_phone)
    has_valid_phone = len(wa_digits) >= 7

    message = (
        f"Hello {booking.assistant.full_name}, I am {booking.customer.full_name} "
        f"regarding my SAHAAYA booking {booking.booking_id} ({booking.service_category}) "
        f"scheduled for {booking.booking_date.isoformat()} at {booking.booking_time}."
    )
    encoded = quote(message)

    return {
        "has_valid_phone": has_valid_phone,
        "prefilled_message": message,
        "whatsapp_url": f"https://wa.me/{wa_digits}?text={encoded}" if has_valid_phone else "",
        "sms_url": f"sms:{dial_digits}?body={encoded}" if has_valid_phone else "",
        "tel_url": f"tel:{dial_digits}" if has_valid_phone else "",
    }


class BookingCreateSerializer(serializers.Serializer):
    """Validates booking input fields and prevents booking dates/times in the past."""

    assistant_id = serializers.IntegerField(required=False, allow_null=True)
    service_category = serializers.CharField(max_length=100)
    booking_date = serializers.DateField()
    booking_time = serializers.CharField(max_length=40)
    duration = serializers.CharField(max_length=40, required=False, default="2 Hours")
    location = serializers.CharField(min_length=2, max_length=200)
    additional_requirements = serializers.CharField(min_length=5)

    def validate_service_category(self, value):
        cleaned = value.strip()
        if cleaned not in VALID_SERVICES:
            raise serializers.ValidationError("Select a valid SAHAAYA service category.")
        return cleaned

    def validate_booking_date(self, value):
        today = timezone.localdate()
        if value < today:
            raise serializers.ValidationError("Booking dates in the past are not allowed.")
        return value

    def validate_assistant_id(self, value):
        if value is None:
            return None
        try:
            assistant_user = User.objects.select_related("assistant_profile").get(
                pk=value,
                role=User.ROLE_ASSISTANT,
                is_active=True,
            )
        except User.DoesNotExist:
            raise serializers.ValidationError("Selected personal assistant was not found.")

        profile = getattr(assistant_user, "assistant_profile", None)
        if profile and profile.approval_status == AssistantProfile.STATUS_REJECTED:
            raise serializers.ValidationError("Selected assistant is unavailable.")
        if PlatformSettings.get_solo().require_assistant_approval:
            if not profile or profile.approval_status != AssistantProfile.STATUS_APPROVED:
                raise serializers.ValidationError("Selected assistant is pending administrator approval.")
        return assistant_user

    def validate(self, attrs):
        booking_date = attrs["booking_date"]
        raw_time = (attrs["booking_time"] or "").strip()
        if not raw_time:
            raise serializers.ValidationError({"booking_time": "Booking time is required."})

        # Prevent earlier-than-now time when booking for today using HH:MM or named slots
        if booking_date == timezone.localdate():
            now_local = timezone.localtime()
            now_minutes = now_local.hour * 60 + now_local.minute
            if re.match(r"^\d{2}:\d{2}$", raw_time):
                hh, mm = map(int, raw_time.split(":"))
                if (hh * 60 + mm) <= now_minutes:
                    raise serializers.ValidationError(
                        {"booking_time": "Please choose a future time for today's date."}
                    )
            else:
                slot_end_minutes = {
                    "Morning (8 AM – 12 PM)": 12 * 60,
                    "Afternoon (12 PM – 4 PM)": 16 * 60,
                    "Evening (4 PM – 8 PM)": 20 * 60,
                }.get(raw_time)
                if slot_end_minutes is not None and now_minutes >= slot_end_minutes:
                    raise serializers.ValidationError(
                        {"booking_time": f"'{raw_time}' has already passed for today. Please pick a later slot or future date."}
                    )

        attrs["booking_time"] = format_display_time(raw_time)
        attrs["location"] = attrs["location"].strip()
        attrs["additional_requirements"] = attrs["additional_requirements"].strip()
        return attrs

    def create(self, validated_data):
        customer = self.context["request"].user
        assistant_user = validated_data.pop("assistant_id", None)
        return Booking.objects.create(
            customer=customer,
            assistant=assistant_user,
            **validated_data,
        )


class CustomerBookingSerializer(serializers.ModelSerializer):
    """
    Customer view of their bookings.
    Assistant phone number and direct contact links are strictly hidden
    until status is Accepted or Completed.
    """

    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    assistant_id = serializers.IntegerField(source="assistant.id", read_only=True, default=None)
    assistant_name = serializers.SerializerMethodField()
    assistant_phone = serializers.SerializerMethodField()
    contact_links = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = [
            "id",
            "booking_id",
            "customer_name",
            "assistant_id",
            "assistant_name",
            "assistant_phone",
            "contact_links",
            "service_category",
            "booking_date",
            "booking_time",
            "duration",
            "location",
            "additional_requirements",
            "status",
            "created_at",
            "accepted_at",
            "completed_at",
        ]

    def get_assistant_name(self, obj):
        if obj.assistant:
            return obj.assistant.full_name
        return "Open Request (Next Available Assistant)"

    def get_assistant_phone(self, obj):
        # Privacy gate: NEVER expose assistant phone number before booking acceptance
        if obj.status in {Booking.STATUS_ACCEPTED, Booking.STATUS_COMPLETED} and obj.assistant:
            return obj.assistant.phone or "Not provided"
        return None

    def get_contact_links(self, obj):
        return build_contact_links_payload(obj)


class AssistantBookingSerializer(serializers.ModelSerializer):
    """
    Personal Assistant view of requests and assigned bookings.
    Customer contact details (phone, email, full location) stay hidden on Pending requests
    and unlock ONLY for authorized Accepted or Completed bookings.
    """

    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    customer_details = serializers.SerializerMethodField()
    is_authorized_details = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = [
            "id",
            "booking_id",
            "customer_name",
            "service_category",
            "booking_date",
            "booking_time",
            "duration",
            "additional_requirements",
            "status",
            "created_at",
            "accepted_at",
            "completed_at",
            "is_authorized_details",
            "customer_details",
        ]

    def _is_authorized(self, obj):
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return False
        return (
            obj.status in {Booking.STATUS_ACCEPTED, Booking.STATUS_COMPLETED}
            and obj.assistant_id == request.user.id
        )

    def get_is_authorized_details(self, obj):
        return self._is_authorized(obj)

    def get_customer_details(self, obj):
        if not self._is_authorized(obj):
            return None
        return {
            "customer_name": obj.customer.full_name,
            "customer_email": obj.customer.email,
            "customer_phone": obj.customer.phone or "Not provided",
            "location": obj.location,
        }


class AdminBookingSerializer(serializers.ModelSerializer):
    """Admin-only serializer showing complete booking records."""

    customer_name = serializers.CharField(source="customer.full_name", read_only=True)
    customer_email = serializers.EmailField(source="customer.email", read_only=True)
    assistant_name = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = [
            "id",
            "booking_id",
            "customer_name",
            "customer_email",
            "assistant_name",
            "service_category",
            "booking_date",
            "booking_time",
            "duration",
            "location",
            "additional_requirements",
            "status",
            "created_at",
            "accepted_at",
            "completed_at",
        ]

    def get_assistant_name(self, obj):
        return obj.assistant.full_name if obj.assistant else "Open Request"

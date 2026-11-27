"""Serializers for public assistant discovery, assistant self-management, and admin review."""

from rest_framework import serializers

from accounts.serializers import VALID_SERVICES, validate_phone_format
from .models import AssistantProfile


class PublicAssistantSerializer(serializers.ModelSerializer):
    """
    Privacy-safe assistant listing serializer.
    STRICTLY omits phone numbers and email addresses before booking acceptance.
    """

    id = serializers.IntegerField(source="user.id", read_only=True)
    profile_id = serializers.IntegerField(source="id", read_only=True)
    full_name = serializers.CharField(source="user.full_name", read_only=True)
    location = serializers.CharField(source="user.location", read_only=True)

    class Meta:
        model = AssistantProfile
        fields = [
            "id",
            "profile_id",
            "full_name",
            "location",
            "services",
            "experience",
            "availability",
            "is_accepting_bookings",
            "approval_status",
        ]


class AssistantSelfSerializer(serializers.ModelSerializer):
    """Allows authenticated Personal Assistants to manage profile, phone, services, and availability."""

    id = serializers.IntegerField(source="user.id", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    full_name = serializers.CharField(source="user.full_name", min_length=2, max_length=150)
    phone = serializers.CharField(source="user.phone", max_length=25)
    location = serializers.CharField(source="user.location", min_length=2, max_length=150)

    class Meta:
        model = AssistantProfile
        fields = [
            "id",
            "email",
            "full_name",
            "phone",
            "location",
            "services",
            "experience",
            "availability",
            "availability_note",
            "is_accepting_bookings",
            "filter_by_offered_services",
            "booking_notifications",
            "approval_status",
        ]
        read_only_fields = ["id", "email", "approval_status"]

    def validate_phone(self, value):
        return validate_phone_format(value)

    def validate_services(self, value):
        if not isinstance(value, list) or len(value) == 0:
            raise serializers.ValidationError("Select at least one service you offer.")
        cleaned = [str(s).strip() for s in value if str(s).strip()]
        invalid = [s for s in cleaned if s not in VALID_SERVICES]
        if invalid:
            raise serializers.ValidationError(f"Unsupported service(s): {', '.join(invalid)}")
        return cleaned

    def validate(self, attrs):
        is_accepting = attrs.get(
            "is_accepting_bookings",
            self.instance.is_accepting_bookings if self.instance else True,
        )
        availability = attrs.get(
            "availability",
            self.instance.availability if self.instance else [],
        )
        if is_accepting and not availability:
            raise serializers.ValidationError(
                {"availability": "Select at least one availability window while accepting bookings."}
            )
        return attrs

    def update(self, instance, validated_data):
        user_data = validated_data.pop("user", {})
        if user_data:
            user = instance.user
            for attr, val in user_data.items():
                setattr(user, attr, val)
            user.save()

        for attr, val in validated_data.items():
            setattr(instance, attr, val)
        instance.save()
        return instance


class AdminAssistantSerializer(serializers.ModelSerializer):
    """Admin-only serializer exposing full assistant details for verification and management."""

    id = serializers.IntegerField(source="user.id", read_only=True)
    profile_id = serializers.IntegerField(source="id", read_only=True)
    full_name = serializers.CharField(source="user.full_name", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    phone = serializers.CharField(source="user.phone", read_only=True)
    location = serializers.CharField(source="user.location", read_only=True)
    date_joined = serializers.DateTimeField(source="user.date_joined", read_only=True)

    class Meta:
        model = AssistantProfile
        fields = [
            "id",
            "profile_id",
            "full_name",
            "email",
            "phone",
            "location",
            "services",
            "experience",
            "availability",
            "availability_note",
            "is_accepting_bookings",
            "approval_status",
            "date_joined",
        ]

"""Serializers for account registration, login, profile updates, and admin user management."""

import re
from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from assistants.models import AssistantProfile
from .models import CustomerProfile, User


VALID_SERVICES = {
    "Daily Errands & Shopping",
    "Elder & Companion Care",
    "Appointment & Travel Escort",
    "Scheduling & Admin Support",
    "Home Organization & Setup",
    "Event & Hospitality Help",
}


def validate_phone_format(value):
    cleaned = re.sub(r"[\s\-().]", "", value or "")
    if not re.match(r"^\+?\d{10,15}$", cleaned):
        raise serializers.ValidationError("Enter a valid phone number (10 to 15 digits).")
    return value.strip()


def validate_password_strength(value):
    if len(value or "") < 8 or not re.search(r"[A-Za-z]", value) or not re.search(r"\d", value):
        raise serializers.ValidationError(
            "Password must be at least 8 characters and include both a letter and a number."
        )
    return value


class PublicRegistrationSerializer(serializers.Serializer):
    """Validates and creates Customer or Personal Assistant accounts (blocks Admin)."""

    role = serializers.ChoiceField(choices=["customer", "assistant"])
    full_name = serializers.CharField(min_length=2, max_length=150)
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=25)
    location = serializers.CharField(min_length=2, max_length=150)
    password = serializers.CharField(write_only=True)

    # Personal Assistant-only fields
    services = serializers.ListField(
        child=serializers.CharField(),
        required=False,
        default=list,
    )
    experience = serializers.CharField(max_length=80, required=False, allow_blank=True)
    availability = serializers.ListField(
        child=serializers.CharField(),
        required=False,
        default=list,
    )

    def validate_email(self, value):
        normalized = value.strip().lower()
        if User.objects.filter(email=normalized).exists():
            raise serializers.ValidationError("An account with this email is already registered.")
        return normalized

    def validate_phone(self, value):
        return validate_phone_format(value)

    def validate_password(self, value):
        return validate_password_strength(value)

    def validate(self, attrs):
        role = attrs.get("role")
        if role == "admin":
            raise serializers.ValidationError(
                {"role": "Administrator accounts cannot be created through public registration."}
            )

        if role == "assistant":
            services = [s.strip() for s in attrs.get("services") or [] if s.strip()]
            invalid_services = [s for s in services if s not in VALID_SERVICES]
            if invalid_services:
                raise serializers.ValidationError(
                    {"services": f"Unsupported service category: {', '.join(invalid_services)}"}
                )
            if not services:
                raise serializers.ValidationError(
                    {"services": "Select at least one service you offer."}
                )
            if not (attrs.get("experience") or "").strip():
                raise serializers.ValidationError(
                    {"experience": "Experience level is required for Personal Assistants."}
                )
            availability = [a.strip() for a in attrs.get("availability") or [] if a.strip()]
            if not availability:
                raise serializers.ValidationError(
                    {"availability": "Select at least one availability window."}
                )
            attrs["services"] = services
            attrs["availability"] = availability
        return attrs

    def create(self, validated_data):
        role = validated_data["role"]
        user = User.objects.create_user(
            email=validated_data["email"],
            password=validated_data["password"],
            role=role,
            full_name=validated_data["full_name"].strip(),
            phone=validated_data["phone"],
            location=validated_data["location"].strip(),
        )

        if role == "customer":
            CustomerProfile.objects.create(user=user)
        elif role == "assistant":
            AssistantProfile.objects.create(
                user=user,
                services=validated_data["services"],
                experience=validated_data["experience"].strip(),
                availability=validated_data["availability"],
                approval_status=AssistantProfile.STATUS_PENDING,
                is_accepting_bookings=True,
            )

        return user


class LoginSerializer(serializers.Serializer):
    """Validates email, password, and optional role selection."""

    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)
    role = serializers.ChoiceField(
        choices=["customer", "assistant", "admin"],
        required=False,
    )

    def validate(self, attrs):
        email = attrs["email"].strip().lower()
        password = attrs["password"]
        requested_role = attrs.get("role")

        matched_user = User.objects.filter(email__iexact=email).first()
        auth_email = matched_user.email if matched_user else email
        user = authenticate(
            request=self.context.get("request"),
            username=auth_email,
            password=password,
        )
        if not user:
            raise serializers.ValidationError("Invalid email or password.")

        if not user.is_active:
            raise serializers.ValidationError("This user account has been deactivated.")

        actual_role = "admin" if (user.is_superuser or user.role == User.ROLE_ADMIN) else user.role
        if requested_role and actual_role != requested_role:
            raise serializers.ValidationError(
                f"This account belongs to the '{actual_role}' role. Select the matching role tab."
            )

        if actual_role == "assistant":
            profile = getattr(user, "assistant_profile", None)
            if profile and profile.approval_status == AssistantProfile.STATUS_REJECTED:
                raise serializers.ValidationError(
                    "Your Personal Assistant application was declined by an administrator."
                )

        attrs["user"] = user
        attrs["actual_role"] = actual_role
        return attrs


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False)
    new_password = serializers.CharField(write_only=True, trim_whitespace=False)
    confirm_password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate_current_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Current password is incorrect.")
        return value

    def validate_new_password(self, value):
        user = self.context["request"].user
        if user.check_password(value):
            raise serializers.ValidationError("Choose a password you have not used before.")
        try:
            validate_password(value, user=user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc
        return value

    def validate(self, attrs):
        if attrs["new_password"] != attrs["confirm_password"]:
            raise serializers.ValidationError(
                {"confirm_password": "New passwords do not match."}
            )
        return attrs


class UserProfileSerializer(serializers.ModelSerializer):
    """Serializer for the authenticated user's profile and customer preferences."""

    preferred_service = serializers.CharField(
        source="customer_profile.preferred_service",
        required=False,
        allow_blank=True,
    )
    booking_notifications = serializers.BooleanField(
        source="customer_profile.booking_notifications",
        required=False,
    )
    reminder_notifications = serializers.BooleanField(
        source="customer_profile.reminder_notifications",
        required=False,
    )

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "full_name",
            "phone",
            "location",
            "role",
            "date_joined",
            "preferred_service",
            "booking_notifications",
            "reminder_notifications",
        ]
        read_only_fields = ["id", "email", "role", "date_joined"]

    def validate_phone(self, value):
        if value:
            return validate_phone_format(value)
        return value

    def update(self, instance, validated_data):
        profile_data = validated_data.pop("customer_profile", None)
        for attr, val in validated_data.items():
            setattr(instance, attr, val)
        instance.save()

        if profile_data is not None and instance.role == User.ROLE_CUSTOMER:
            profile, _ = CustomerProfile.objects.get_or_create(user=instance)
            for attr, val in profile_data.items():
                setattr(profile, attr, val)
            profile.save()
        return instance


class AdminCustomerSerializer(serializers.ModelSerializer):
    """Admin-only serializer for inspecting and managing registered customers."""

    booking_count = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "full_name",
            "email",
            "phone",
            "location",
            "role",
            "is_active",
            "date_joined",
            "booking_count",
        ]

    def get_booking_count(self, obj):
        return obj.customer_bookings.count()

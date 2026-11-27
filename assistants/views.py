"""Views for assistant search/filtering, self-management, and admin approval workflows."""

from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdminRole, IsAssistant
from notifications.models import Notification, PlatformSettings
from notifications.services import log_platform_activity
from .models import AssistantProfile
from .serializers import (
    AdminAssistantSerializer,
    AssistantSelfSerializer,
    PublicAssistantSerializer,
)


class PublicAssistantListView(APIView):
    """
    Search and filter available assistants without exposing phone numbers.
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        cfg = PlatformSettings.get_solo()
        qs = AssistantProfile.objects.select_related("user").filter(
            user__is_active=True,
            is_accepting_bookings=True,
        ).exclude(approval_status=AssistantProfile.STATUS_REJECTED)

        if cfg.require_assistant_approval:
            qs = qs.filter(approval_status=AssistantProfile.STATUS_APPROVED)

        search = (request.query_params.get("search") or "").strip().lower()
        service = (request.query_params.get("service") or "").strip()

        results = []
        for profile in qs:
            services = profile.services or []
            if service and service not in services:
                continue
            if search:
                haystack = " ".join(
                    [
                        profile.user.full_name,
                        profile.user.location,
                        profile.experience,
                        *services,
                    ]
                ).lower()
                if search not in haystack:
                    continue
            results.append(profile)

        serializer = PublicAssistantSerializer(results, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class AssistantSelfProfileView(APIView):
    """Allows a signed-in Personal Assistant to manage profile, phone, services, and availability."""

    permission_classes = [IsAssistant]

    def get(self, request):
        profile, _ = AssistantProfile.objects.get_or_create(
            user=request.user,
            defaults={"services": [], "experience": "", "availability": []},
        )
        return Response(AssistantSelfSerializer(profile).data)

    def patch(self, request):
        profile, _ = AssistantProfile.objects.get_or_create(
            user=request.user,
            defaults={"services": [], "experience": "", "availability": []},
        )
        serializer = AssistantSelfSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_200_OK)


class AdminAssistantListView(APIView):
    """Admin-only view listing all registered personal assistants with filters."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        qs = AssistantProfile.objects.select_related("user").all()
        approval = (request.query_params.get("approval_status") or "").strip()
        service = (request.query_params.get("service") or "").strip()
        search = (request.query_params.get("search") or "").strip().lower()

        if approval:
            qs = qs.filter(approval_status=approval)

        results = []
        for profile in qs:
            services = profile.services or []
            if service and service not in services:
                continue
            if search:
                haystack = " ".join(
                    [
                        profile.user.full_name,
                        profile.user.email,
                        profile.user.location,
                        profile.experience,
                        *services,
                    ]
                ).lower()
                if search not in haystack:
                    continue
            results.append(profile)

        return Response(AdminAssistantSerializer(results, many=True).data)


class AdminAssistantApprovalView(APIView):
    """Admin-only endpoint to Approve or Reject a personal assistant account."""

    permission_classes = [IsAdminRole]

    def post(self, request, user_id, action):
        if action not in {"approve", "reject"}:
            return Response({"detail": "Invalid approval action."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            profile = AssistantProfile.objects.select_related("user").get(user__id=user_id)
        except AssistantProfile.DoesNotExist:
            return Response({"detail": "Assistant profile not found."}, status=status.HTTP_404_NOT_FOUND)

        new_status = (
            AssistantProfile.STATUS_APPROVED
            if action == "approve"
            else AssistantProfile.STATUS_REJECTED
        )
        profile.approval_status = new_status
        profile.reviewed_by = request.user
        profile.reviewed_at = timezone.now()
        profile.save()

        Notification.objects.create(
            recipient=profile.user,
            title=(
                "Assistant Profile Approved"
                if new_status == AssistantProfile.STATUS_APPROVED
                else "Assistant Application Declined"
            ),
            message=(
                "Your SAHAAYA Personal Assistant profile has been approved by an administrator."
                if new_status == AssistantProfile.STATUS_APPROVED
                else "Your SAHAAYA Personal Assistant application was declined by an administrator."
            ),
            notification_type="approval",
        )
        log_platform_activity(
            category="Approvals",
            actor=request.user.email,
            action=f"{new_status} Personal Assistant",
            details=f"{profile.user.full_name} ({profile.user.email})",
        )

        return Response(AdminAssistantSerializer(profile).data, status=status.HTTP_200_OK)

"""API views for user notifications, contact feedback, activity logs, and admin settings."""

from django.db.models import Q
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdminRole
from .models import ActivityLog, Feedback, Notification, PlatformSettings
from .serializers import (
    ActivityLogSerializer,
    FeedbackAdminSerializer,
    FeedbackCreateSerializer,
    NotificationSerializer,
    PlatformSettingsSerializer,
)
from .services import create_admin_notifications, log_platform_activity


class NotificationListView(APIView):
    """Lists notifications strictly belonging to the authenticated user."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = Notification.objects.filter(recipient=request.user)
        unread_only = (request.query_params.get("unread") or "").lower() == "true"
        if unread_only:
            qs = qs.filter(is_read=False)
        unread_count = Notification.objects.filter(recipient=request.user, is_read=False).count()
        return Response(
            {
                "unread_count": unread_count,
                "notifications": NotificationSerializer(qs, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class NotificationMarkReadView(APIView):
    """Marks a single notification belonging to the current user as read."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        try:
            notif = Notification.objects.get(pk=pk, recipient=request.user)
        except Notification.DoesNotExist:
            return Response({"detail": "Notification not found."}, status=status.HTTP_404_NOT_FOUND)
        notif.is_read = True
        notif.save(update_fields=["is_read"])
        return Response(NotificationSerializer(notif).data)


class NotificationMarkAllReadView(APIView):
    """Marks all notifications for the current user as read."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        updated = Notification.objects.filter(recipient=request.user, is_read=False).update(is_read=True)
        return Response({"marked_read": updated}, status=status.HTTP_200_OK)


class NotificationClearView(APIView):
    """Clears notification history for the authenticated user."""

    permission_classes = [IsAuthenticated]

    def delete(self, request):
        deleted, _ = Notification.objects.filter(recipient=request.user).delete()
        return Response({"deleted": deleted}, status=status.HTTP_200_OK)


class FeedbackCreateView(APIView):
    """Public contact/feedback submission endpoint."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = FeedbackCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        feedback = serializer.save()

        create_admin_notifications(
            title="New Feedback Received",
            message=f"{feedback.sender_name} submitted feedback under '{feedback.topic}'.",
            notification_type="feedback",
        )
        log_platform_activity(
            category="Feedback",
            actor=feedback.sender_name,
            action="Submitted Feedback",
            details=f"{feedback.feedback_id} ({feedback.topic})",
        )
        return Response(FeedbackAdminSerializer(feedback).data, status=status.HTTP_201_CREATED)


class AdminFeedbackListView(APIView):
    """Admin-only list of feedback entries with search and status filters."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        qs = Feedback.objects.all()
        status_filter = (request.query_params.get("status") or "").strip()
        search = (request.query_params.get("search") or "").strip()
        if status_filter:
            qs = qs.filter(status=status_filter)
        if search:
            qs = qs.filter(
                Q(feedback_id__icontains=search)
                | Q(sender_name__icontains=search)
                | Q(sender_email__icontains=search)
                | Q(topic__icontains=search)
                | Q(message__icontains=search)
            )
        return Response(FeedbackAdminSerializer(qs, many=True).data)


class AdminFeedbackDetailView(APIView):
    """Admin-only update or delete feedback entry."""

    permission_classes = [IsAdminRole]

    def patch(self, request, feedback_id):
        try:
            fb = Feedback.objects.get(feedback_id=feedback_id)
        except Feedback.DoesNotExist:
            return Response({"detail": "Feedback not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = FeedbackAdminSerializer(fb, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        log_platform_activity(
            category="Feedback",
            actor=request.user.email,
            action=f"Marked Feedback {fb.status}",
            details=f"{fb.feedback_id} ({fb.topic})",
        )
        return Response(serializer.data)

    def delete(self, request, feedback_id):
        try:
            fb = Feedback.objects.get(feedback_id=feedback_id)
        except Feedback.DoesNotExist:
            return Response({"detail": "Feedback not found."}, status=status.HTTP_404_NOT_FOUND)

        fb.delete()
        log_platform_activity(
            category="Feedback",
            actor=request.user.email,
            action="Removed Feedback Entry",
            details=feedback_id,
        )
        return Response({"message": "Feedback deleted."}, status=status.HTTP_200_OK)


class AdminActivityLogView(APIView):
    """Admin-only view and clear endpoint for the platform activity audit log."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        qs = ActivityLog.objects.all()
        category = (request.query_params.get("category") or "").strip()
        search = (request.query_params.get("search") or "").strip()
        if category:
            qs = qs.filter(category=category)
        if search:
            qs = qs.filter(
                Q(category__icontains=search)
                | Q(actor__icontains=search)
                | Q(action__icontains=search)
                | Q(details__icontains=search)
            )
        return Response(ActivityLogSerializer(qs, many=True).data)

    def delete(self, request):
        deleted, _ = ActivityLog.objects.all().delete()
        return Response({"deleted": deleted}, status=status.HTTP_200_OK)


class AdminPlatformSettingsView(APIView):
    """Admin-only platform governance settings endpoint."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        return Response(PlatformSettingsSerializer(PlatformSettings.get_solo()).data)

    def patch(self, request):
        cfg = PlatformSettings.get_solo()
        serializer = PlatformSettingsSerializer(cfg, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        log_platform_activity(
            category="System",
            actor=request.user.email,
            action="Updated Platform Settings",
            details=f"Require Approval: {cfg.require_assistant_approval}",
        )
        return Response(serializer.data)

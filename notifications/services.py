"""Service helpers for creating notifications and audit log entries."""

from django.contrib.auth import get_user_model
from .models import ActivityLog, Notification, PlatformSettings


def log_platform_activity(category, actor, action, details=""):
    cfg = PlatformSettings.get_solo()
    if not cfg.enable_activity_log:
        return None
    return ActivityLog.objects.create(
        category=category,
        actor=actor,
        action=action,
        details=details,
    )


def create_user_notification(user, title, message, notification_type="booking", booking=None):
    if not user:
        return None
    return Notification.objects.create(
        recipient=user,
        title=title,
        message=message,
        notification_type=notification_type,
        booking=booking,
    )


def create_admin_notifications(title, message, notification_type="system", booking=None):
    cfg = PlatformSettings.get_solo()
    if not cfg.admin_notifications:
        return []
    User = get_user_model()
    admins = User.objects.filter(role="admin", is_active=True) | User.objects.filter(
        is_superuser=True, is_active=True
    )
    created = []
    for admin_user in admins.distinct():
        created.append(
            Notification.objects.create(
                recipient=admin_user,
                title=title,
                message=message,
                notification_type=notification_type,
                booking=booking,
            )
        )
    return created

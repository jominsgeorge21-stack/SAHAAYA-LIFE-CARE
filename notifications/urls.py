"""URL routing for notifications, feedback, activity logs, and admin settings."""

from django.urls import path
from .views import (
    AdminActivityLogView,
    AdminFeedbackDetailView,
    AdminFeedbackListView,
    AdminPlatformSettingsView,
    FeedbackCreateView,
    NotificationClearView,
    NotificationListView,
    NotificationMarkAllReadView,
    NotificationMarkReadView,
)

urlpatterns = [
    path("", NotificationListView.as_view(), name="api-notifications-list"),
    path("<int:pk>/read/", NotificationMarkReadView.as_view(), name="api-notification-read"),
    path("mark-all-read/", NotificationMarkAllReadView.as_view(), name="api-notifications-mark-all"),
    path("clear/", NotificationClearView.as_view(), name="api-notifications-clear"),
    path("feedback/", FeedbackCreateView.as_view(), name="api-feedback-create"),
    path("admin/feedback/", AdminFeedbackListView.as_view(), name="api-admin-feedback-list"),
    path("admin/feedback/<str:feedback_id>/", AdminFeedbackDetailView.as_view(), name="api-admin-feedback-detail"),
    path("admin/activity/", AdminActivityLogView.as_view(), name="api-admin-activity"),
    path("admin/settings/", AdminPlatformSettingsView.as_view(), name="api-admin-settings"),
]

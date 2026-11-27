"""URL routing for assistants API."""

from django.urls import path
from .views import (
    AdminAssistantApprovalView,
    AdminAssistantListView,
    AssistantSelfProfileView,
    PublicAssistantListView,
)

urlpatterns = [
    path("", PublicAssistantListView.as_view(), name="api-assistants-list"),
    path("me/", AssistantSelfProfileView.as_view(), name="api-assistant-self"),
    path("admin/", AdminAssistantListView.as_view(), name="api-admin-assistants"),
    path(
        "admin/<int:user_id>/<str:action>/",
        AdminAssistantApprovalView.as_view(),
        name="api-admin-assistant-approval",
    ),
]

"""URL routing for JSON & PDF reports API."""

from django.urls import path
from .views import (
    AdminReportPDFView,
    AdminReportView,
    AssistantReportPDFView,
    AssistantReportView,
    CustomerReportPDFView,
    CustomerReportView,
    UnifiedRoleSummaryView,
)

urlpatterns = [
    path("summary/", UnifiedRoleSummaryView.as_view(), name="api-reports-summary"),
    path("customer/", CustomerReportView.as_view(), name="api-reports-customer"),
    path("customer/pdf/", CustomerReportPDFView.as_view(), name="api-reports-customer-pdf"),
    path("assistant/", AssistantReportView.as_view(), name="api-reports-assistant"),
    path("assistant/pdf/", AssistantReportPDFView.as_view(), name="api-reports-assistant-pdf"),
    path("admin/", AdminReportView.as_view(), name="api-reports-admin"),
    path("admin/pdf/", AdminReportPDFView.as_view(), name="api-reports-admin-pdf"),
]

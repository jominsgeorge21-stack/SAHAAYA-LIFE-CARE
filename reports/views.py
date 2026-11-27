"""Role-protected JSON & PDF report views for Customer, Assistant, and Admin."""

from django.db.models import Q
from django.http import HttpResponse
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from accounts.permissions import IsAdminRole, IsAssistant, IsCustomer
from accounts.serializers import VALID_SERVICES
from assistants.models import AssistantProfile
from bookings.models import Booking
from bookings.serializers import (
    AdminBookingSerializer,
    AssistantBookingSerializer,
    CustomerBookingSerializer,
)
from notifications.models import Feedback
from .models import ReportLog
from .pdf_generator import build_sahaaya_pdf


def _compute_booking_stats(qs):
    bookings = list(qs)
    counts = {
        "total": len(bookings),
        "pending": 0,
        "accepted": 0,
        "rejected": 0,
        "cancelled": 0,
        "completed": 0,
    }
    service_breakdown = {srv: 0 for srv in sorted(VALID_SERVICES)}
    for b in bookings:
        key = b.status.lower()
        if key in counts:
            counts[key] += 1
        service_breakdown[b.service_category] = service_breakdown.get(b.service_category, 0) + 1
    return counts, service_breakdown, bookings


def _build_admin_report_payload():
    customers_qs = User.objects.filter(role=User.ROLE_CUSTOMER)
    assistants_qs = AssistantProfile.objects.select_related("user").all()
    bookings_qs = Booking.objects.select_related("customer", "assistant").all()
    counts, service_breakdown, bookings = _compute_booking_stats(bookings_qs)

    return {
        "role": "admin",
        "stats": {
            "total_customers": customers_qs.count(),
            "total_assistants": assistants_qs.count(),
            "approved_assistants": assistants_qs.filter(
                approval_status=AssistantProfile.STATUS_APPROVED
            ).count(),
            "pending_assistants": assistants_qs.filter(
                approval_status=AssistantProfile.STATUS_PENDING
            ).count(),
            "total_feedback": Feedback.objects.count(),
            **counts,
        },
        "service_breakdown": service_breakdown,
        "bookings": AdminBookingSerializer(bookings, many=True).data,
    }


def _build_customer_report_payload(user, request):
    qs = Booking.objects.select_related("customer", "assistant").filter(customer=user)
    counts, service_breakdown, bookings = _compute_booking_stats(qs)
    return {
        "role": "customer",
        "stats": counts,
        "service_breakdown": service_breakdown,
        "bookings": CustomerBookingSerializer(bookings, many=True).data,
    }


def _build_assistant_report_payload(user, request):
    qs = Booking.objects.select_related("customer", "assistant").filter(
        Q(assistant=user) | Q(rejected_by=user) | Q(status=Booking.STATUS_PENDING, assistant__isnull=True)
    )
    counts, service_breakdown, bookings = _compute_booking_stats(qs)
    return {
        "role": "assistant",
        "stats": counts,
        "service_breakdown": service_breakdown,
        "bookings": AssistantBookingSerializer(
            bookings, many=True, context={"request": request}
        ).data,
    }


class CustomerReportView(APIView):
    """JSON report of the authenticated customer's bookings."""

    permission_classes = [IsCustomer]

    def get(self, request):
        payload = _build_customer_report_payload(request.user, request)
        ReportLog.objects.create(
            generated_by=request.user,
            report_role="customer",
            report_scope="bookings",
            output_format="json",
            record_count=payload["stats"]["total"],
        )
        return Response(payload)


class AssistantReportView(APIView):
    """JSON report of the authenticated assistant's requests and assignments."""

    permission_classes = [IsAssistant]

    def get(self, request):
        payload = _build_assistant_report_payload(request.user, request)
        ReportLog.objects.create(
            generated_by=request.user,
            report_role="assistant",
            report_scope="bookings",
            output_format="json",
            record_count=payload["stats"]["total"],
        )
        return Response(payload)


class AdminReportView(APIView):
    """JSON platform-wide statistics and booking summary for Administrators."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        payload = _build_admin_report_payload()
        ReportLog.objects.create(
            generated_by=request.user,
            report_role="admin",
            report_scope="platform",
            output_format="json",
            record_count=payload["stats"]["total"],
        )
        return Response(payload)


class UnifiedRoleSummaryView(APIView):
    """Dispatches the role-appropriate report payload for reports.html."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        role = "admin" if request.user.is_superuser else request.user.role
        if role == "admin":
            return Response(_build_admin_report_payload())
        if role == "assistant":
            return Response(_build_assistant_report_payload(request.user, request))
        return Response(_build_customer_report_payload(request.user, request))


def _pdf_response(pdf_bytes, filename):
    response = HttpResponse(pdf_bytes, content_type="application/pdf")
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


class CustomerReportPDFView(APIView):
    """Generates a downloadable PDF report for the authenticated Customer."""

    permission_classes = [IsCustomer]

    def get(self, request):
        payload = _build_customer_report_payload(request.user, request)
        stats = payload["stats"]
        summary_pairs = [
            ("Total", stats["total"]),
            ("Pending", stats["pending"]),
            ("Accepted", stats["accepted"]),
            ("Completed", stats["completed"]),
            ("Cancelled/Rej", stats["cancelled"] + stats["rejected"]),
        ]
        headers = ["Booking ID", "Service", "Assistant", "Date & Time", "Location", "Status"]
        rows = [
            [
                b["booking_id"],
                b["service_category"],
                b["assistant_name"],
                f"{b['booking_date']} ({b['booking_time']})",
                b["location"],
                b["status"],
            ]
            for b in payload["bookings"]
        ]
        pdf_bytes = build_sahaaya_pdf(
            title="Customer Booking Report",
            subtitle="Customer Activity Summary",
            generated_by=f"{request.user.full_name} ({request.user.email})",
            summary_pairs=summary_pairs,
            table_headers=headers,
            table_rows=rows,
        )
        ReportLog.objects.create(
            generated_by=request.user,
            report_role="customer",
            report_scope="bookings",
            output_format="pdf",
            record_count=len(rows),
        )
        return _pdf_response(pdf_bytes, "sahaaya-customer-report.pdf")


class AssistantReportPDFView(APIView):
    """Generates a downloadable PDF report for the authenticated Personal Assistant."""

    permission_classes = [IsAssistant]

    def get(self, request):
        payload = _build_assistant_report_payload(request.user, request)
        stats = payload["stats"]
        summary_pairs = [
            ("Total", stats["total"]),
            ("Pending", stats["pending"]),
            ("Accepted", stats["accepted"]),
            ("Completed", stats["completed"]),
            ("Rejected", stats["rejected"]),
        ]
        headers = ["Booking ID", "Customer", "Service", "Date & Time", "Status"]
        rows = [
            [
                b["booking_id"],
                b["customer_name"],
                b["service_category"],
                f"{b['booking_date']} ({b['booking_time']})",
                b["status"],
            ]
            for b in payload["bookings"]
        ]
        pdf_bytes = build_sahaaya_pdf(
            title="Personal Assistant Report",
            subtitle="Requests & Assignment Summary",
            generated_by=f"{request.user.full_name} ({request.user.email})",
            summary_pairs=summary_pairs,
            table_headers=headers,
            table_rows=rows,
        )
        ReportLog.objects.create(
            generated_by=request.user,
            report_role="assistant",
            report_scope="bookings",
            output_format="pdf",
            record_count=len(rows),
        )
        return _pdf_response(pdf_bytes, "sahaaya-assistant-report.pdf")


class AdminReportPDFView(APIView):
    """Generates a downloadable PDF platform report for Administrators."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        scope = (request.query_params.get("scope") or "bookings").lower()
        if scope not in {"bookings", "customers", "assistants"}:
            return Response(
                {"detail": "Invalid report scope. Use bookings, customers, or assistants."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payload = _build_admin_report_payload()
        stats = payload["stats"]
        summary_pairs = [
            ("Customers", stats["total_customers"]),
            ("Assistants", stats["total_assistants"]),
            ("Approved", stats["approved_assistants"]),
            ("Bookings", stats["total"]),
            ("Completed", stats["completed"]),
        ]

        if scope == "customers":
            customers = User.objects.filter(role=User.ROLE_CUSTOMER)
            headers = ["ID", "Name", "Email", "Phone", "Location"]
            rows = [
                [c.id, c.full_name, c.email, c.phone or "—", c.location or "—"]
                for c in customers
            ]
            subtitle = "Registered Customers Directory"
        elif scope == "assistants":
            assistants = AssistantProfile.objects.select_related("user").all()
            headers = ["Name", "Email", "Location", "Services", "Approval"]
            rows = [
                [
                    a.user.full_name,
                    a.user.email,
                    a.user.location or "—",
                    ", ".join(a.services or []) or "—",
                    a.approval_status,
                ]
                for a in assistants
            ]
            subtitle = "Personal Assistants Directory"
        else:
            headers = ["Booking ID", "Customer", "Service", "Assistant", "Date & Time", "Status"]
            rows = [
                [
                    b["booking_id"],
                    b["customer_name"],
                    b["service_category"],
                    b["assistant_name"],
                    f"{b['booking_date']} ({b['booking_time']})",
                    b["status"],
                ]
                for b in payload["bookings"]
            ]
            subtitle = "Platform Bookings Summary"

        pdf_bytes = build_sahaaya_pdf(
            title=f"Admin Report ({scope.title()})",
            subtitle=subtitle,
            generated_by=request.user.email,
            summary_pairs=summary_pairs,
            table_headers=headers,
            table_rows=rows,
        )
        ReportLog.objects.create(
            generated_by=request.user,
            report_role="admin",
            report_scope=scope,
            output_format="pdf",
            record_count=len(rows),
        )
        return _pdf_response(pdf_bytes, f"sahaaya-admin-{scope}-report.pdf")

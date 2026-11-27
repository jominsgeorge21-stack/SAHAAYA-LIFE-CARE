"""Tests for role-restricted JSON & PDF reports, notifications & feedback moderation."""

from datetime import timedelta
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import CustomerProfile
from assistants.models import AssistantProfile
from bookings.models import Booking
from reports.models import ReportLog

User = get_user_model()


class ReportsAndFeedbackTests(APITestCase):
    """Ensures PDF generation works per role and cross-role endpoints stay blocked."""

    def setUp(self):
        self.admin = User.objects.create_superuser(
            email="admin@reports.test",
            password="AdminPassword123!",
            full_name="Platform Admin",
        )
        self.customer = User.objects.create_user(
            email="cust@reports.test",
            password="Password123!",
            role="customer",
            full_name="Customer One",
            phone="9876543210",
            location="Bengaluru",
        )
        CustomerProfile.objects.create(user=self.customer)

        self.assistant = User.objects.create_user(
            email="ast@reports.test",
            password="Password123!",
            role="assistant",
            full_name="Assistant One",
            phone="9123456789",
            location="Bengaluru",
        )
        AssistantProfile.objects.create(
            user=self.assistant,
            services=["Scheduling & Admin Support"],
            experience="1 - 2 years",
            availability=["Weekday Afternoons"],
            approval_status=AssistantProfile.STATUS_APPROVED,
        )

        Booking.objects.create(
            customer=self.customer,
            assistant=self.assistant,
            service_category="Scheduling & Admin Support",
            booking_date=timezone.localdate() + timedelta(days=2),
            booking_time="11:00 AM",
            location="MG Road",
            additional_requirements="Calendar filing and appointment confirmations.",
            status=Booking.STATUS_ACCEPTED,
        )

    def test_role_isolation_and_pdf_generation(self):
        # Anonymous rejected
        self.assertEqual(
            self.client.get("/api/reports/summary/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )

        # Customer access + PDF
        self.client.force_authenticate(user=self.customer)
        self.assertEqual(self.client.get("/api/reports/admin/").status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.client.get("/api/reports/assistant/").status_code, status.HTTP_403_FORBIDDEN)
        cust_pdf = self.client.get("/api/reports/customer/pdf/")
        self.assertEqual(cust_pdf.status_code, status.HTTP_200_OK)
        self.assertEqual(cust_pdf["Content-Type"], "application/pdf")
        self.assertTrue(cust_pdf.content.startswith(b"%PDF-"))

        # Assistant access + PDF
        self.client.force_authenticate(user=self.assistant)
        self.assertEqual(self.client.get("/api/reports/admin/").status_code, status.HTTP_403_FORBIDDEN)
        ast_pdf = self.client.get("/api/reports/assistant/pdf/")
        self.assertEqual(ast_pdf.status_code, status.HTTP_200_OK)
        self.assertTrue(ast_pdf.content.startswith(b"%PDF-"))

        # Admin JSON & scoped PDFs
        self.client.force_authenticate(user=self.admin)
        admin_json = self.client.get("/api/reports/admin/")
        self.assertEqual(admin_json.status_code, status.HTTP_200_OK)
        self.assertEqual(admin_json.data["stats"]["total_customers"], 1)
        self.assertEqual(admin_json.data["stats"]["total_assistants"], 1)
        self.assertEqual(admin_json.data["stats"]["total"], 1)

        for scope in ["bookings", "customers", "assistants"]:
            adm_pdf = self.client.get(f"/api/reports/admin/pdf/?scope={scope}")
            self.assertEqual(adm_pdf.status_code, status.HTTP_200_OK)
            self.assertEqual(adm_pdf["Content-Type"], "application/pdf")
            self.assertTrue(adm_pdf.content.startswith(b"%PDF-"))

        self.assertGreaterEqual(ReportLog.objects.count(), 5)

    def test_public_feedback_submission_and_admin_moderation(self):
        self.client.force_authenticate(user=None)
        fb_resp = self.client.post(
            "/api/notifications/feedback/",
            {
                "sender_name": "Visitor Test",
                "sender_email": "visitor@example.com",
                "topic": "Service Inquiry",
                "message": "Does SAHAAYA cover morning hospital escort bookings?",
            },
            format="json",
        )
        self.assertEqual(fb_resp.status_code, status.HTTP_201_CREATED)
        feedback_id = fb_resp.data["feedback_id"]
        self.assertEqual(fb_resp.data["status"], "Open")

        self.client.force_authenticate(user=self.admin)
        patch_fb = self.client.patch(
            f"/api/notifications/admin/feedback/{feedback_id}/",
            {"status": "Resolved"},
            format="json",
        )
        self.assertEqual(patch_fb.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_fb.data["status"], "Resolved")

    def test_pdf_escapes_xml_special_characters_and_sets_csrf_cookie(self):
        special_customer = User.objects.create_user(
            email="special&cust@reports.test",
            password="Password123!",
            role="customer",
            full_name="Meera & Care <VIP>",
            phone="9876543211",
            location="HSR & Sector 2 <Block A>",
        )
        CustomerProfile.objects.create(user=special_customer)
        Booking.objects.create(
            customer=special_customer,
            assistant=self.assistant,
            service_category="Daily Errands & Shopping",
            booking_date=timezone.localdate() + timedelta(days=3),
            booking_time="09:00 AM",
            location="HSR & Sector 2 <Block A>",
            additional_requirements="Needs groceries & pharmacy pickup <urgent>.",
            status=Booking.STATUS_PENDING,
        )

        self.client.force_authenticate(user=special_customer)
        pdf_resp = self.client.get("/api/reports/customer/pdf/")
        self.assertEqual(pdf_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(pdf_resp["Content-Type"], "application/pdf")
        self.assertTrue(pdf_resp.content.startswith(b"%PDF-"))

        self.client.force_authenticate(user=None)
        home_resp = self.client.get("/")
        self.assertEqual(home_resp.status_code, status.HTTP_200_OK)
        self.assertIn("csrftoken", home_resp.cookies)

    def test_logged_in_session_can_submit_feedback_with_csrf_token(self):
        from django.test import Client

        csrf_client = Client(enforce_csrf_checks=True, HTTP_HOST="127.0.0.1")
        landing = csrf_client.get("/index.html")
        csrf_token = landing.cookies["csrftoken"].value

        login_resp = csrf_client.post(
            "/api/accounts/login/",
            data='{"email":"cust@reports.test","password":"Password123!","role":"customer"}',
            content_type="application/json",
            headers={"X-CSRFToken": csrf_token},
        )
        self.assertEqual(login_resp.status_code, status.HTTP_200_OK)
        rotated_csrf = login_resp.cookies["csrftoken"].value

        fb_resp = csrf_client.post(
            "/api/notifications/feedback/",
            data=(
                '{"sender_name":"Customer One","sender_email":"cust@reports.test",'
                '"topic":"General Support","message":"Testing feedback submission while signed in."}'
            ),
            content_type="application/json",
            headers={"X-CSRFToken": rotated_csrf},
        )
        self.assertEqual(fb_resp.status_code, status.HTTP_201_CREATED)

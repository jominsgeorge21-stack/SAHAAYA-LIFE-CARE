"""Workflow, validation, privacy, and notification tests for SAHAAYA bookings."""

from datetime import timedelta
import json
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import CustomerProfile
from assistants.models import AssistantProfile
from notifications.models import PlatformSettings

User = get_user_model()


class BookingPrivacyAndLifecycleTests(APITestCase):
    """Tests phone withholding, past-date rejection, accept/reject/cancel/complete & notifications."""

    def setUp(self):
        self.customer = User.objects.create_user(
            email="customer@sahaaya.test",
            password="Password123!",
            role="customer",
            full_name="Meera Krishnan",
            phone="+919000011111",
            location="Indiranagar, Bengaluru",
        )
        CustomerProfile.objects.create(user=self.customer)

        self.other_customer = User.objects.create_user(
            email="other@sahaaya.test",
            password="Password123!",
            role="customer",
            full_name="Other Client",
            phone="+919000022222",
            location="Whitefield",
        )
        CustomerProfile.objects.create(user=self.other_customer)

        self.assistant = User.objects.create_user(
            email="assistant@sahaaya.test",
            password="Password123!",
            role="assistant",
            full_name="Karthik Rao",
            phone="+919888877777",
            location="Koramangala, Bengaluru",
        )
        AssistantProfile.objects.create(
            user=self.assistant,
            services=["Elder & Companion Care", "Daily Errands & Shopping"],
            experience="3 - 5 years",
            availability=["Weekday Mornings"],
            approval_status=AssistantProfile.STATUS_APPROVED,
            is_accepting_bookings=True,
        )

        self.tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        self.yesterday = (timezone.localdate() - timedelta(days=1)).isoformat()

    def test_public_assistant_listing_omits_phone_and_email(self):
        resp = self.client.get("/api/assistants/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data), 1)
        item = resp.data[0]
        self.assertNotIn("phone", item)
        self.assertNotIn("email", item)
        self.assertEqual(item["full_name"], "Karthik Rao")

    def test_past_booking_date_is_rejected(self):
        self.client.force_authenticate(user=self.customer)
        resp = self.client.post(
            "/api/bookings/",
            {
                "assistant_id": self.assistant.id,
                "service_category": "Elder & Companion Care",
                "booking_date": self.yesterday,
                "booking_time": "10:00",
                "duration": "2 Hours",
                "location": "Indiranagar",
                "additional_requirements": "Hospital checkup escort needed.",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_past_time_for_today_is_rejected(self):
        self.client.force_authenticate(user=self.customer)
        today_iso = timezone.localdate().isoformat()
        resp = self.client.post(
            "/api/bookings/",
            {
                "assistant_id": self.assistant.id,
                "service_category": "Elder & Companion Care",
                "booking_date": today_iso,
                "booking_time": "00:00",
                "duration": "1 Hour",
                "location": "Indiranagar",
                "additional_requirements": "Past time today rejection check.",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_booking_accept_unlocks_phone_and_authorized_customer_details(self):
        self.client.force_authenticate(user=self.customer)
        create_resp = self.client.post(
            "/api/bookings/",
            {
                "assistant_id": self.assistant.id,
                "service_category": "Elder & Companion Care",
                "booking_date": self.tomorrow,
                "booking_time": "10:30",
                "duration": "3 Hours",
                "location": "12th Main, Indiranagar",
                "additional_requirements": "Accompany parent for dental checkup.",
            },
            format="json",
        )
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        booking_id = create_resp.data["booking_id"]
        self.assertTrue(booking_id.startswith("SAH-"))
        self.assertEqual(create_resp.data["status"], "Pending")
        # CRITICAL: phone & contact links must be None while Pending
        self.assertIsNone(create_resp.data["assistant_phone"])
        self.assertIsNone(create_resp.data["contact_links"])

        # Unrelated customer cannot access or cancel booking
        self.client.force_authenticate(user=self.other_customer)
        self.assertEqual(
            self.client.get(f"/api/bookings/{booking_id}/").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.post(f"/api/bookings/{booking_id}/cancel/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Assistant inspects Pending request -> customer contact details must be withheld
        self.client.force_authenticate(user=self.assistant)
        ast_list = self.client.get("/api/bookings/")
        self.assertEqual(ast_list.status_code, status.HTTP_200_OK)
        self.assertEqual(len(ast_list.data), 1)
        self.assertFalse(ast_list.data[0]["is_authorized_details"])
        self.assertIsNone(ast_list.data[0]["customer_details"])

        # Direct customer-details endpoint blocked before acceptance
        pre_auth_details = self.client.get(f"/api/bookings/{booking_id}/customer-details/")
        self.assertEqual(pre_auth_details.status_code, status.HTTP_403_FORBIDDEN)

        # Assistant received notification for booking creation
        ast_notifs = self.client.get("/api/notifications/")
        self.assertGreaterEqual(ast_notifs.data["unread_count"], 1)

        # Assistant accepts booking -> unlocks customer details and customer sees phone + links
        accept_resp = self.client.post(f"/api/bookings/{booking_id}/accept/")
        self.assertEqual(accept_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(accept_resp.data["status"], "Accepted")
        self.assertTrue(accept_resp.data["is_authorized_details"])

        post_auth_details = self.client.get(f"/api/bookings/{booking_id}/customer-details/")
        self.assertEqual(post_auth_details.status_code, status.HTTP_200_OK)
        self.assertEqual(post_auth_details.data["customer_phone"], "+919000011111")
        self.assertEqual(post_auth_details.data["location"], "12th Main, Indiranagar")

        # Customer now sees assistant phone + wa.me/sms/tel links and Booking Accepted alert
        self.client.force_authenticate(user=self.customer)
        cust_detail = self.client.get(f"/api/bookings/{booking_id}/")
        self.assertEqual(cust_detail.status_code, status.HTTP_200_OK)
        self.assertEqual(cust_detail.data["assistant_phone"], "+919888877777")
        links = cust_detail.data["contact_links"]
        self.assertTrue(links["has_valid_phone"])
        self.assertTrue(links["whatsapp_url"].startswith("https://wa.me/919888877777?text="))
        self.assertTrue(links["sms_url"].startswith("sms:+919888877777?body="))
        self.assertEqual(links["tel_url"], "tel:+919888877777")

        # Cannot cancel an Accepted booking
        bad_cancel = self.client.post(f"/api/bookings/{booking_id}/cancel/")
        self.assertEqual(bad_cancel.status_code, status.HTTP_400_BAD_REQUEST)

        # Assistant completes booking
        self.client.force_authenticate(user=self.assistant)
        complete_resp = self.client.post(f"/api/bookings/{booking_id}/complete/")
        self.assertEqual(complete_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(complete_resp.data["status"], "Completed")

    def test_pending_cancel_and_reject_preserve_phone_privacy(self):
        self.client.force_authenticate(user=self.customer)
        b1 = self.client.post(
            "/api/bookings/",
            {
                "assistant_id": self.assistant.id,
                "service_category": "Daily Errands & Shopping",
                "booking_date": self.tomorrow,
                "booking_time": "14:00",
                "location": "Jayanagar",
                "additional_requirements": "Monthly pharmacy pickup.",
            },
            format="json",
        ).data["booking_id"]
        cancel_resp = self.client.post(f"/api/bookings/{b1}/cancel/")
        self.assertEqual(cancel_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(cancel_resp.data["status"], "Cancelled")
        self.assertIsNone(cancel_resp.data["assistant_phone"])

        b2 = self.client.post(
            "/api/bookings/",
            {
                "assistant_id": self.assistant.id,
                "service_category": "Daily Errands & Shopping",
                "booking_date": self.tomorrow,
                "booking_time": "16:00",
                "location": "HSR Layout",
                "additional_requirements": "Grocery errand run.",
            },
            format="json",
        ).data["booking_id"]

        self.client.force_authenticate(user=self.assistant)
        reject_resp = self.client.post(f"/api/bookings/{b2}/reject/")
        self.assertEqual(reject_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(reject_resp.data["status"], "Rejected")

        self.client.force_authenticate(user=self.customer)
        cust_b2 = self.client.get(f"/api/bookings/{b2}/").data
        self.assertEqual(cust_b2["status"], "Rejected")
        self.assertIsNone(cust_b2["assistant_phone"])

    def test_require_approval_blocks_booking_pending_assistant(self):
        cfg = PlatformSettings.get_solo()
        cfg.require_assistant_approval = True
        cfg.save()

        pending_ast = User.objects.create_user(
            email="pending.ast@sahaaya.test",
            password="Password123!",
            role="assistant",
            full_name="Pending Assistant",
            phone="+919777766666",
            location="Koramangala",
        )
        AssistantProfile.objects.create(
            user=pending_ast,
            services=["Daily Errands & Shopping"],
            experience="1 - 2 years",
            availability=["Weekends"],
            approval_status=AssistantProfile.STATUS_PENDING,
            is_accepting_bookings=True,
        )

        self.client.force_authenticate(user=self.customer)
        resp = self.client.post(
            "/api/bookings/",
            {
                "assistant_id": pending_ast.id,
                "service_category": "Daily Errands & Shopping",
                "booking_date": self.tomorrow,
                "booking_time": "11:00",
                "location": "Koramangala",
                "additional_requirements": "Shopping errand assistance.",
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Pending assistant also cannot accept open requests when approval is required
        self.client.force_authenticate(user=pending_ast)
        open_booking = self.client.force_authenticate(user=self.customer)
        created = self.client.post(
            "/api/bookings/",
            {
                "assistant_id": None,
                "service_category": "Daily Errands & Shopping",
                "booking_date": self.tomorrow,
                "booking_time": "15:00",
                "location": "Koramangala",
                "additional_requirements": "Open shopping request.",
            },
            format="json",
        ).data["booking_id"]
        self.client.force_authenticate(user=pending_ast)
        accept_attempt = self.client.post(f"/api/bookings/{created}/accept/")
        self.assertEqual(accept_attempt.status_code, status.HTTP_403_FORBIDDEN)


class FullStackWSGIWorkflowTests(TestCase):
    """End-to-end WSGI stack verification for frontend HTML/CSS/JS routes + token REST APIs."""

    def test_frontend_routes_and_end_to_end_token_flow(self):
        c = Client(HTTP_HOST="127.0.0.1")

        # 1. Verify HTML & JS asset serving + MIME types
        for page in [
            "/",
            "/index.html",
            "/login.html",
            "/register.html",
            "/booking.html",
            "/customer-dashboard.html",
            "/assistant-dashboard.html",
            "/admin-dashboard.html",
            "/reports.html",
        ]:
            res = c.get(page)
            self.assertEqual(res.status_code, 200)
            self.assertIn("text/html", res.headers.get("Content-Type", ""))

        js_res = c.get("/js/api.js")
        self.assertEqual(js_res.status_code, 200)
        self.assertIn("javascript", js_res.headers.get("Content-Type", "").lower())

        fallback_res = c.get("/js/static-fallback.js")
        self.assertEqual(fallback_res.status_code, 200)
        self.assertIn("javascript", fallback_res.headers.get("Content-Type", "").lower())

        chatbot_res = c.get("/js/chatbot.js")
        self.assertEqual(chatbot_res.status_code, 200)
        self.assertIn("javascript", chatbot_res.headers.get("Content-Type", "").lower())

        # 2. Register Customer and Personal Assistant via WSGI JSON endpoint
        cust_reg = c.post(
            "/api/accounts/register/",
            data=json.dumps({
                "role": "customer",
                "full_name": "WSGI Customer",
                "email": "wsgi.cust@sahaaya.test",
                "phone": "9876543210",
                "location": "Indiranagar",
                "password": "Password123!",
            }),
            content_type="application/json",
        )
        self.assertEqual(cust_reg.status_code, 201)

        ast_reg = c.post(
            "/api/accounts/register/",
            data=json.dumps({
                "role": "assistant",
                "full_name": "WSGI Assistant",
                "email": "wsgi.ast@sahaaya.test",
                "phone": "+919876501234",
                "location": "Koramangala",
                "experience": "3 - 5 years",
                "services": ["Daily Errands & Shopping"],
                "availability": ["Weekday Mornings"],
                "password": "Password123!",
            }),
            content_type="application/json",
        )
        self.assertEqual(ast_reg.status_code, 201)

        # 3. Token login flow for both users
        cust_token = json.loads(
            c.post(
                "/api/accounts/login/",
                data=json.dumps({
                    "email": "wsgi.cust@sahaaya.test",
                    "password": "Password123!",
                    "role": "customer",
                }),
                content_type="application/json",
            ).content
        )["token"]

        ast_token = json.loads(
            c.post(
                "/api/accounts/login/",
                data=json.dumps({
                    "email": "wsgi.ast@sahaaya.test",
                    "password": "Password123!",
                    "role": "assistant",
                }),
                content_type="application/json",
            ).content
        )["token"]

        # 4. Customer submits future booking and verifies phone privacy before acceptance
        tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        api_client = Client(HTTP_HOST="127.0.0.1")
        created_resp = api_client.post(
            "/api/bookings/",
            data=json.dumps({
                "assistant_id": json.loads(ast_reg.content)["user"]["id"],
                "service_category": "Daily Errands & Shopping",
                "booking_date": tomorrow,
                "booking_time": "Morning (8 AM – 12 PM)",
                "duration": "2 Hours",
                "location": "Indiranagar",
                "additional_requirements": "Pharmacy and grocery assistance.",
            }),
            content_type="application/json",
            headers={"Authorization": f"Token {cust_token}"},
        )
        self.assertEqual(created_resp.status_code, 201)
        created = json.loads(created_resp.content)
        self.assertIsNone(created["assistant_phone"])

        # 5. Assistant accepts -> unlocks phone + PDF download works
        accept_resp = api_client.post(
            f"/api/bookings/{created['booking_id']}/accept/",
            content_type="application/json",
            headers={"Authorization": f"Token {ast_token}"},
        )
        self.assertEqual(accept_resp.status_code, 200)

        pdf_resp = api_client.get(
            "/api/reports/customer/pdf/",
            headers={"Authorization": f"Token {cust_token}"},
        )
        self.assertEqual(pdf_resp.status_code, 200)
        self.assertEqual(pdf_resp["Content-Type"], "application/pdf")
        self.assertTrue(pdf_resp.content.startswith(b"%PDF-"))

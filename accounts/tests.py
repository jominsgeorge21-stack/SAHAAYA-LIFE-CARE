"""Security and authentication API tests for the SAHAAYA accounts & assistants apps."""

from django.contrib.auth import get_user_model
from django.test import Client
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from assistants.models import AssistantProfile

User = get_user_model()


class AccountsSecurityAndAuthTests(APITestCase):
    """Verifies role-based registration, public admin block, login routing, and permissions."""

    def test_authenticated_user_can_change_password_and_keep_session(self):
        user = User.objects.create_user(
            email="password.change@example.com",
            password="OriginalPassword123!",
            role="customer",
            full_name="Password Change",
        )
        old_token = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {old_token.key}")

        response = self.client.post(
            "/api/accounts/change-password/",
            {
                "current_password": "OriginalPassword123!",
                "new_password": "VioletRiver824!",
                "confirm_password": "VioletRiver824!",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        user.refresh_from_db()
        self.assertTrue(user.check_password("VioletRiver824!"))
        self.assertFalse(user.check_password("OriginalPassword123!"))
        self.assertFalse(Token.objects.filter(key=old_token.key).exists())
        self.assertNotEqual(response.data["token"], old_token.key)

        self.client.credentials(HTTP_AUTHORIZATION=f"Token {response.data['token']}")
        self.assertEqual(
            self.client.get("/api/accounts/profile/").status_code,
            status.HTTP_200_OK,
        )

    def test_change_password_rejects_wrong_current_password_and_mismatch(self):
        user = User.objects.create_user(
            email="password.reject@example.com",
            password="OriginalPassword123!",
            role="customer",
            full_name="Password Reject",
        )
        token = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

        wrong_current = self.client.post(
            "/api/accounts/change-password/",
            {
                "current_password": "WrongPassword123!",
                "new_password": "VioletRiver824!",
                "confirm_password": "VioletRiver824!",
            },
            format="json",
        )
        mismatch = self.client.post(
            "/api/accounts/change-password/",
            {
                "current_password": "OriginalPassword123!",
                "new_password": "VioletRiver824!",
                "confirm_password": "AmberSky231!",
            },
            format="json",
        )

        self.assertEqual(wrong_current.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(mismatch.status_code, status.HTTP_400_BAD_REQUEST)
        user.refresh_from_db()
        self.assertTrue(user.check_password("OriginalPassword123!"))

    def test_public_admin_registration_is_blocked(self):
        response = self.client.post(
            "/api/accounts/register/",
            {
                "role": "admin",
                "full_name": "Unauthorized Admin",
                "email": "fakeadmin@example.com",
                "phone": "+919876543210",
                "location": "Bengaluru",
                "password": "StrongPassword123",
                "confirm_password": "StrongPassword123",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(User.objects.filter(email="fakeadmin@example.com").exists())

    def test_customer_registration_login_and_profile_update(self):
        reg_resp = self.client.post(
            "/api/accounts/register/",
            {
                "role": "customer",
                "full_name": "Asha Nair",
                "email": "asha.cust@example.com",
                "phone": "9876543210",
                "location": "Kochi",
                "password": "Password123!",
                "confirm_password": "Password123!",
            },
            format="json",
        )
        self.assertEqual(reg_resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(reg_resp.data["user"]["role"], "customer")

        # Role mismatch tab rejected
        mismatch_resp = self.client.post(
            "/api/accounts/login/",
            {"email": "asha.cust@example.com", "password": "Password123!", "role": "assistant"},
            format="json",
        )
        self.assertEqual(mismatch_resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid customer login
        login_resp = self.client.post(
            "/api/accounts/login/",
            {"email": "asha.cust@example.com", "password": "Password123!", "role": "customer"},
            format="json",
        )
        self.assertEqual(login_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(login_resp.data["redirect_to"], "customer-dashboard.html")
        token = login_resp.data["token"]

        # Customer cannot access admin customer list
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token}")
        forbidden_admin = self.client.get("/api/accounts/admin/customers/")
        self.assertEqual(forbidden_admin.status_code, status.HTTP_403_FORBIDDEN)

        # Customer can update own profile & preferences
        patch_resp = self.client.patch(
            "/api/accounts/profile/",
            {"location": "Ernakulam", "preferred_service": "Elder & Companion Care"},
            format="json",
        )
        self.assertEqual(patch_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_resp.data["location"], "Ernakulam")
        self.assertEqual(patch_resp.data["preferred_service"], "Elder & Companion Care")

    def test_assistant_registration_approval_and_rejected_login_block(self):
        admin_user = User.objects.create_superuser(
            email="admin@sahaaya.test",
            password="AdminPassword123!",
            full_name="SAHAAYA Admin",
        )

        reg_resp = self.client.post(
            "/api/accounts/register/",
            {
                "role": "assistant",
                "full_name": "Ravi Menon",
                "email": "ravi.ast@example.com",
                "phone": "9123456789",
                "location": "Mysuru",
                "experience": "3 - 5 years",
                "services": ["Daily Errands & Shopping", "Elder & Companion Care"],
                "availability": ["Weekday Mornings", "Weekends"],
                "password": "AssistantPassword123!",
                "confirm_password": "AssistantPassword123!",
            },
            format="json",
        )
        self.assertEqual(reg_resp.status_code, status.HTTP_201_CREATED)
        ast_user = User.objects.get(email="ravi.ast@example.com")
        self.assertEqual(ast_user.assistant_profile.approval_status, AssistantProfile.STATUS_PENDING)

        # Authenticate as admin and reject assistant -> login should be blocked
        self.client.force_authenticate(user=admin_user)
        reject_resp = self.client.post(f"/api/assistants/admin/{ast_user.id}/reject/")
        self.assertEqual(reject_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(reject_resp.data["approval_status"], AssistantProfile.STATUS_REJECTED)

        self.client.force_authenticate(user=None)
        blocked_login = self.client.post(
            "/api/accounts/login/",
            {"email": "ravi.ast@example.com", "password": "AssistantPassword123!", "role": "assistant"},
            format="json",
        )
        self.assertEqual(blocked_login.status_code, status.HTTP_400_BAD_REQUEST)

        # Admin approves -> login succeeds
        self.client.force_authenticate(user=admin_user)
        approve_resp = self.client.post(f"/api/assistants/admin/{ast_user.id}/approve/")
        self.assertEqual(approve_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(approve_resp.data["approval_status"], AssistantProfile.STATUS_APPROVED)

        self.client.force_authenticate(user=None)
        ok_login = self.client.post(
            "/api/accounts/login/",
            {"email": "ravi.ast@example.com", "password": "AssistantPassword123!", "role": "assistant"},
            format="json",
        )
        self.assertEqual(ok_login.status_code, status.HTTP_200_OK)
        self.assertEqual(ok_login.data["redirect_to"], "assistant-dashboard.html")

    def test_admin_tab_login_succeeds_over_existing_assistant_session_and_short_password(self):
        ast_user = User.objects.create_user(
            email="existing.ast@example.com",
            password="Password123!",
            role="assistant",
            full_name="Active Assistant",
        )
        admin_user = User.objects.create_superuser(
            email="AdminUser@Sahaaya.Test",
            password="short",
            full_name="CLI Superuser",
        )

        # Simulate switching to Admin tab while an Assistant sessionid cookie is already active
        csrf_client = Client(enforce_csrf_checks=True, HTTP_HOST="127.0.0.1")
        csrf_client.force_login(ast_user)

        admin_login = csrf_client.post(
            "/api/accounts/login/",
            '{"email":"adminuser@sahaaya.test","password":"short","role":"admin"}',
            content_type="application/json",
        )
        self.assertEqual(admin_login.status_code, status.HTTP_200_OK)
        payload = admin_login.json()
        self.assertEqual(payload["redirect_to"], "admin-dashboard.html")
        self.assertEqual(payload["user"]["role"], "admin")

        # Verify session-token sync works for active Django session
        sync_resp = csrf_client.get("/api/accounts/session-token/")
        self.assertEqual(sync_resp.status_code, status.HTTP_200_OK)
        self.assertTrue(sync_resp.json()["authenticated"])
        self.assertEqual(sync_resp.json()["user"]["role"], "admin")

        # Verify Admin Token can load all Admin dashboard endpoints cleanly
        token = payload["token"]
        for url in [
            "/api/accounts/admin/customers/",
            "/api/assistants/admin/",
            "/api/bookings/",
            "/api/notifications/admin/feedback/",
            "/api/notifications/admin/activity/",
            "/api/notifications/",
            "/api/notifications/admin/settings/",
            "/api/reports/admin/",
        ]:
            resp = csrf_client.get(url, headers={"Authorization": f"Token {token}"})
            self.assertEqual(resp.status_code, status.HTTP_200_OK, f"{url} returned {resp.status_code}")

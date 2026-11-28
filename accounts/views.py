"""API views for user registration, login, logout, profile management, and admin customer oversight."""

from django.contrib.auth import login, logout, update_session_auth_hash
from django.db.models import Q
from rest_framework import status
from rest_framework.authentication import SessionAuthentication, TokenAuthentication
from rest_framework.authtoken.models import Token
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from notifications.services import create_admin_notifications, log_platform_activity
from .models import User
from .permissions import IsAdminRole
from .serializers import (
    AdminCustomerSerializer,
    ChangePasswordSerializer,
    LoginSerializer,
    PublicRegistrationSerializer,
    UserProfileSerializer,
)

DASHBOARD_ROUTES = {
    "customer": "customer-dashboard.html",
    "assistant": "assistant-dashboard.html",
    "admin": "admin-dashboard.html",
}


class RegisterView(APIView):
    """Public registration endpoint for Customer and Personal Assistant roles only."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        requested_role = str(request.data.get("role", "")).strip().lower()
        if requested_role == "admin":
            return Response(
                {"detail": "Administrator accounts cannot be created through public registration."},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = PublicRegistrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()

        # Notify admins & log activity in SQLite
        role_title = "Personal Assistant" if user.role == "assistant" else "Customer"
        notif_title = (
            "New Assistant Pending Approval"
            if user.role == "assistant"
            else "New Customer Registered"
        )
        create_admin_notifications(
            title=notif_title,
            message=f"{user.full_name} ({user.email}) registered as a {role_title} in {user.location}.",
            notification_type="approval" if user.role == "assistant" else "user",
        )
        log_platform_activity(
            category="Users",
            actor=user.full_name,
            action=(
                "Assistant Registered (Pending Review)"
                if user.role == "assistant"
                else "Customer Registered"
            ),
            details=f"{user.email} • {user.location}",
        )

        return Response(
            {
                "message": "Account registered successfully.",
                "user": {
                    "id": user.id,
                    "email": user.email,
                    "full_name": user.full_name,
                    "role": user.role,
                    "location": user.location,
                },
            },
            status=status.HTTP_201_CREATED,
        )


class LoginView(APIView):
    """Authenticates Customer, Personal Assistant, and Admin accounts."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = LoginSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)

        user = serializer.validated_data["user"]
        actual_role = serializer.validated_data["actual_role"]

        login(request, user)
        token, _ = Token.objects.get_or_create(user=user)

        if actual_role == "admin":
            log_platform_activity(
                category="System",
                actor=user.email,
                action="Admin Signed In",
                details="Authenticated access to Admin Console",
            )

        user_payload = {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "phone": user.phone,
            "location": user.location,
            "role": actual_role,
        }
        if actual_role == "assistant" and hasattr(user, "assistant_profile"):
            user_payload["approval_status"] = user.assistant_profile.approval_status

        return Response(
            {
                "token": token.key,
                "user": user_payload,
                "redirect_to": DASHBOARD_ROUTES.get(actual_role, "index.html"),
            },
            status=status.HTTP_200_OK,
        )


class LogoutView(APIView):
    """Logs out the current session and revokes the DRF auth token."""

    authentication_classes = [TokenAuthentication]
    permission_classes = [AllowAny]

    def post(self, request):
        if request.user and request.user.is_authenticated:
            Token.objects.filter(user=request.user).delete()
        logout(request)
        return Response({"message": "Logged out successfully."}, status=status.HTTP_200_OK)


class SessionStatusView(APIView):
    """Returns DRF token & user payload if an authenticated Django session cookie exists."""

    authentication_classes = [SessionAuthentication]
    permission_classes = [AllowAny]

    def get(self, request):
        user = request.user
        if not user or not user.is_authenticated or not user.is_active:
            return Response({"authenticated": False}, status=status.HTTP_200_OK)

        actual_role = "admin" if (user.is_superuser or user.role == User.ROLE_ADMIN) else user.role
        token, _ = Token.objects.get_or_create(user=user)
        user_payload = {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "phone": user.phone,
            "location": user.location,
            "role": actual_role,
        }
        if actual_role == "assistant" and hasattr(user, "assistant_profile"):
            user_payload["approval_status"] = user.assistant_profile.approval_status

        return Response(
            {
                "authenticated": True,
                "token": token.key,
                "user": user_payload,
            },
            status=status.HTTP_200_OK,
        )


class ChangePasswordView(APIView):
    """Changes the authenticated user's password and rotates their API token."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)

        user = request.user
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password"])
        update_session_auth_hash(request._request, user)

        Token.objects.filter(user=user).delete()
        token = Token.objects.create(user=user)
        return Response(
            {
                "message": "Password changed successfully.",
                "token": token.key,
            },
            status=status.HTTP_200_OK,
        )


class ProfileView(APIView):
    """Retrieve or update the authenticated user's own profile."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        serializer = UserProfileSerializer(request.user)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def patch(self, request):
        serializer = UserProfileSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_200_OK)


class AdminCustomerListView(APIView):
    """Admin-only list of registered customers with search and location filtering."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        qs = User.objects.filter(role=User.ROLE_CUSTOMER)
        search = (request.query_params.get("search") or "").strip()
        location = (request.query_params.get("location") or "").strip()

        if location:
            qs = qs.filter(location__iexact=location)
        if search:
            qs = qs.filter(
                Q(full_name__icontains=search)
                | Q(email__icontains=search)
                | Q(phone__icontains=search)
                | Q(location__icontains=search)
            )

        serializer = AdminCustomerSerializer(qs, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class AdminCustomerDetailView(APIView):
    """Admin-only customer inspection and removal endpoint."""

    permission_classes = [IsAdminRole]

    def get(self, request, pk):
        try:
            customer = User.objects.get(pk=pk, role=User.ROLE_CUSTOMER)
        except User.DoesNotExist:
            return Response({"detail": "Customer not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(AdminCustomerSerializer(customer).data)

    def delete(self, request, pk):
        try:
            customer = User.objects.get(pk=pk, role=User.ROLE_CUSTOMER)
        except User.DoesNotExist:
            return Response({"detail": "Customer not found."}, status=status.HTTP_404_NOT_FOUND)

        name = customer.full_name
        email = customer.email
        customer.delete()

        log_platform_activity(
            category="Users",
            actor=request.user.email,
            action="Removed Customer Account",
            details=f"{name} ({email})",
        )
        return Response(
            {"message": f"Customer '{name}' removed."},
            status=status.HTTP_200_OK,
        )

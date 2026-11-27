"""Role-protected API views for the SAHAAYA personal assistant booking system."""

from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from accounts.permissions import IsAdminRole, IsAssistant, IsCustomerOrAdmin
from assistants.models import AssistantProfile
from notifications.models import PlatformSettings
from notifications.services import (
    create_admin_notifications,
    create_user_notification,
    log_platform_activity,
)
from .models import Booking
from .serializers import (
    AdminBookingSerializer,
    AssistantBookingSerializer,
    BookingCreateSerializer,
    CustomerBookingSerializer,
)


def _get_booking_or_404(booking_id):
    return Booking.objects.select_related("customer", "assistant", "rejected_by").filter(
        booking_id=booking_id
    ).first()


class BookingListCreateView(APIView):
    """
    GET: Lists bookings strictly scoped to the authenticated user's role.
    POST: Creates a new booking (Customer or Admin) and notifies the assistant(s) & admin.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        role = "admin" if user.is_superuser else user.role

        if role == "admin":
            qs = Booking.objects.select_related("customer", "assistant").all()
            status_q = (request.query_params.get("status") or "").strip()
            service_q = (request.query_params.get("service") or "").strip()
            search_q = (request.query_params.get("search") or "").strip()
            if status_q:
                qs = qs.filter(status=status_q)
            if service_q:
                qs = qs.filter(service_category=service_q)
            if search_q:
                qs = qs.filter(
                    Q(booking_id__icontains=search_q)
                    | Q(customer__full_name__icontains=search_q)
                    | Q(customer__email__icontains=search_q)
                    | Q(assistant__full_name__icontains=search_q)
                    | Q(location__icontains=search_q)
                    | Q(service_category__icontains=search_q)
                )
            return Response(AdminBookingSerializer(qs, many=True).data)

        if role == "assistant":
            profile = getattr(user, "assistant_profile", None)
            offered = (profile.services or []) if profile else []
            filter_by_services = (
                bool(profile.filter_by_offered_services)
                and (request.query_params.get("ignore_service_filter") != "true")
            ) if profile else False

            pending_qs = Booking.objects.select_related("customer", "assistant").filter(
                status=Booking.STATUS_PENDING
            ).filter(Q(assistant=user) | Q(assistant__isnull=True))

            if PlatformSettings.get_solo().require_assistant_approval:
                if not profile or profile.approval_status != AssistantProfile.STATUS_APPROVED:
                    pending_qs = pending_qs.filter(assistant=user)

            if filter_by_services and offered:
                pending_qs = pending_qs.filter(service_category__in=offered)

            assigned_qs = Booking.objects.select_related("customer", "assistant").filter(
                Q(assistant=user) | Q(rejected_by=user)
            ).exclude(status=Booking.STATUS_PENDING)

            combined = list(pending_qs) + list(assigned_qs)
            combined.sort(key=lambda b: b.created_at, reverse=True)
            return Response(
                AssistantBookingSerializer(combined, many=True, context={"request": request}).data
            )

        # Customer strictly sees only their own bookings
        qs = Booking.objects.select_related("customer", "assistant").filter(customer=user)
        return Response(CustomerBookingSerializer(qs, many=True).data)

    def post(self, request):
        user = request.user
        role = "admin" if user.is_superuser else user.role
        if role not in {"customer", "admin"}:
            return Response(
                {"detail": "Only Customer accounts can submit assistant booking requests."},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = BookingCreateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        booking = serializer.save()

        # Customer confirmation notification
        cust_profile = getattr(user, "customer_profile", None)
        if not cust_profile or cust_profile.booking_notifications:
            create_user_notification(
                user=user,
                title="Booking Request Submitted",
                message=(
                    f"{booking.booking_id}: {booking.service_category} on {booking.booking_date} "
                    f"({booking.booking_time}) is Pending assistant review."
                ),
                notification_type="booking",
                booking=booking,
            )

        # Notify targeted assistant, or eligible active assistants for an Open Request
        if booking.assistant:
            ast_profile = getattr(booking.assistant, "assistant_profile", None)
            if not ast_profile or ast_profile.booking_notifications:
                create_user_notification(
                    user=booking.assistant,
                    title="New Booking Request",
                    message=(
                        f"{booking.booking_id}: {booking.customer.full_name} requested "
                        f"{booking.service_category} on {booking.booking_date} ({booking.booking_time})."
                    ),
                    notification_type="request",
                    booking=booking,
                )
        else:
            eligible_profiles = AssistantProfile.objects.select_related("user").filter(
                user__is_active=True,
                is_accepting_bookings=True,
                booking_notifications=True,
            ).exclude(approval_status=AssistantProfile.STATUS_REJECTED)
            if PlatformSettings.get_solo().require_assistant_approval:
                eligible_profiles = eligible_profiles.filter(
                    approval_status=AssistantProfile.STATUS_APPROVED
                )
            for ap in eligible_profiles:
                create_user_notification(
                    user=ap.user,
                    title="New Open Booking Request",
                    message=(
                        f"{booking.booking_id}: {booking.customer.full_name} requested "
                        f"{booking.service_category} on {booking.booking_date} ({booking.booking_time})."
                    ),
                    notification_type="request",
                    booking=booking,
                )

        create_admin_notifications(
            title="New Booking Created",
            message=f"{booking.booking_id}: {booking.customer.full_name} booked {booking.service_category} for {booking.booking_date}.",
            notification_type="booking",
            booking=booking,
        )
        log_platform_activity(
            category="Bookings",
            actor=booking.customer.full_name,
            action="Created Booking Request",
            details=f"{booking.booking_id} • {booking.service_category} on {booking.booking_date}",
        )

        return Response(CustomerBookingSerializer(booking).data, status=status.HTTP_201_CREATED)


class BookingDetailView(APIView):
    """Retrieve a specific booking only if the authenticated user is authorized."""

    permission_classes = [IsAuthenticated]

    def get(self, request, booking_id):
        booking = _get_booking_or_404(booking_id)
        if not booking:
            return Response({"detail": "Booking not found."}, status=status.HTTP_404_NOT_FOUND)

        user = request.user
        role = "admin" if user.is_superuser else user.role

        if role == "admin":
            return Response(AdminBookingSerializer(booking).data)

        if role == "customer" and booking.customer_id == user.id:
            return Response(CustomerBookingSerializer(booking).data)

        if role == "assistant" and (
            booking.assistant_id == user.id
            or booking.rejected_by_id == user.id
            or (booking.status == Booking.STATUS_PENDING and booking.assistant is None)
        ):
            return Response(
                AssistantBookingSerializer(booking, context={"request": request}).data
            )

        return Response(
            {"detail": "You do not have permission to access this booking."},
            status=status.HTTP_403_FORBIDDEN,
        )


class AcceptBookingView(APIView):
    """Allows a Personal Assistant to accept a Pending booking request."""

    permission_classes = [IsAssistant]

    def post(self, request, booking_id):
        booking = _get_booking_or_404(booking_id)
        if not booking:
            return Response({"detail": "Booking not found."}, status=status.HTTP_404_NOT_FOUND)

        if PlatformSettings.get_solo().require_assistant_approval:
            ast_profile = getattr(request.user, "assistant_profile", None)
            if not ast_profile or ast_profile.approval_status != AssistantProfile.STATUS_APPROVED:
                return Response(
                    {"detail": "Administrator approval is required before accepting bookings."},
                    status=status.HTTP_403_FORBIDDEN,
                )

        if booking.status != Booking.STATUS_PENDING:
            return Response(
                {"detail": f"Booking is already {booking.status} and cannot be accepted."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if booking.assistant_id and booking.assistant_id != request.user.id:
            return Response(
                {"detail": "This booking request is assigned to a different assistant."},
                status=status.HTTP_403_FORBIDDEN,
            )

        booking.status = Booking.STATUS_ACCEPTED
        booking.assistant = request.user
        booking.accepted_at = timezone.now()
        booking.save()

        create_user_notification(
            user=booking.customer,
            title="Booking Accepted",
            message=(
                f"{request.user.full_name} accepted your {booking.service_category} booking "
                f"({booking.booking_id}) for {booking.booking_date}. Assistant contact details are now available."
            ),
            notification_type="status",
            booking=booking,
        )
        create_user_notification(
            user=request.user,
            title="Booking Accepted",
            message=f"You accepted booking {booking.booking_id} ({booking.service_category}) for {booking.booking_date}.",
            notification_type="status",
            booking=booking,
        )
        log_platform_activity(
            category="Bookings",
            actor=request.user.full_name,
            action="Accepted Booking",
            details=f"{booking.booking_id} • {booking.service_category}",
        )

        return Response(
            AssistantBookingSerializer(booking, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class RejectBookingView(APIView):
    """Allows a Personal Assistant to reject a Pending booking request."""

    permission_classes = [IsAssistant]

    def post(self, request, booking_id):
        booking = _get_booking_or_404(booking_id)
        if not booking:
            return Response({"detail": "Booking not found."}, status=status.HTTP_404_NOT_FOUND)

        if PlatformSettings.get_solo().require_assistant_approval:
            ast_profile = getattr(request.user, "assistant_profile", None)
            if not ast_profile or ast_profile.approval_status != AssistantProfile.STATUS_APPROVED:
                return Response(
                    {"detail": "Administrator approval is required before accepting bookings."},
                    status=status.HTTP_403_FORBIDDEN,
                )

        if booking.status != Booking.STATUS_PENDING:
            return Response(
                {"detail": f"Booking is already {booking.status} and cannot be rejected."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if booking.assistant_id and booking.assistant_id != request.user.id:
            return Response(
                {"detail": "This booking request is assigned to a different assistant."},
                status=status.HTTP_403_FORBIDDEN,
            )

        booking.status = Booking.STATUS_REJECTED
        booking.rejected_by = request.user
        booking.save()

        create_user_notification(
            user=booking.customer,
            title="Booking Request Rejected",
            message=f"Request {booking.booking_id} ({booking.service_category} on {booking.booking_date}) was rejected.",
            notification_type="status",
            booking=booking,
        )
        log_platform_activity(
            category="Bookings",
            actor=request.user.full_name,
            action="Rejected Booking",
            details=f"{booking.booking_id} • {booking.service_category}",
        )

        return Response(
            AssistantBookingSerializer(booking, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class CompleteBookingView(APIView):
    """Allows the assigned Assistant or Admin to mark an Accepted booking as Completed."""

    permission_classes = [IsAuthenticated]

    def post(self, request, booking_id):
        booking = _get_booking_or_404(booking_id)
        if not booking:
            return Response({"detail": "Booking not found."}, status=status.HTTP_404_NOT_FOUND)

        is_admin = request.user.is_superuser or request.user.role == "admin"
        is_assigned_assistant = (
            request.user.role == "assistant" and booking.assistant_id == request.user.id
        )
        if not (is_admin or is_assigned_assistant):
            return Response(
                {"detail": "You are not authorized to complete this booking."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if booking.status != Booking.STATUS_ACCEPTED:
            return Response(
                {"detail": "Only Accepted bookings can be marked as Completed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        booking.status = Booking.STATUS_COMPLETED
        booking.completed_at = timezone.now()
        booking.save()

        create_user_notification(
            user=booking.customer,
            title="Booking Completed",
            message=f"Your {booking.service_category} booking ({booking.booking_id}) has been marked Completed.",
            notification_type="status",
            booking=booking,
        )
        if booking.assistant:
            create_user_notification(
                user=booking.assistant,
                title="Booking Completed",
                message=f"Booking {booking.booking_id} ({booking.service_category}) marked as Completed.",
                notification_type="status",
                booking=booking,
            )
        log_platform_activity(
            category="Bookings",
            actor=request.user.full_name,
            action="Completed Booking",
            details=f"{booking.booking_id} • {booking.service_category}",
        )

        return Response({"booking_id": booking.booking_id, "status": booking.status})


class CancelBookingView(APIView):
    """Allows the owning Customer (or Admin) to cancel an eligible Pending booking."""

    permission_classes = [IsCustomerOrAdmin]

    def post(self, request, booking_id):
        booking = _get_booking_or_404(booking_id)
        if not booking:
            return Response({"detail": "Booking not found."}, status=status.HTTP_404_NOT_FOUND)

        is_admin = request.user.is_superuser or request.user.role == "admin"
        if not is_admin and booking.customer_id != request.user.id:
            return Response(
                {"detail": "You can only cancel your own bookings."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if booking.status != Booking.STATUS_PENDING:
            return Response(
                {"detail": "Only Pending bookings are eligible for cancellation."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        booking.status = Booking.STATUS_CANCELLED
        booking.save()

        create_user_notification(
            user=booking.customer,
            title="Booking Cancelled",
            message=f"Your {booking.service_category} request ({booking.booking_id}) for {booking.booking_date} has been cancelled.",
            notification_type="status",
            booking=booking,
        )
        log_platform_activity(
            category="Bookings",
            actor=request.user.full_name,
            action="Cancelled Booking",
            details=f"{booking.booking_id} • {booking.service_category}",
        )

        return Response(CustomerBookingSerializer(booking).data, status=status.HTTP_200_OK)


class AuthorizedCustomerDetailsView(APIView):
    """
    Exposes customer contact & location details ONLY to the assistant
    who has Accepted the booking (or Admin). Strictly rejects unauthorized access.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, booking_id):
        booking = _get_booking_or_404(booking_id)
        if not booking:
            return Response({"detail": "Booking not found."}, status=status.HTTP_404_NOT_FOUND)

        is_admin = request.user.is_superuser or request.user.role == "admin"
        is_authorized_assistant = (
            request.user.role == "assistant"
            and booking.assistant_id == request.user.id
            and booking.status in {Booking.STATUS_ACCEPTED, Booking.STATUS_COMPLETED}
        )

        if not (is_admin or is_authorized_assistant):
            return Response(
                {"detail": "Customer details are only accessible for authorized accepted bookings."},
                status=status.HTTP_403_FORBIDDEN,
            )

        return Response(
            {
                "booking_id": booking.booking_id,
                "status": booking.status,
                "customer_name": booking.customer.full_name,
                "customer_email": booking.customer.email,
                "customer_phone": booking.customer.phone or "Not provided",
                "location": booking.location,
                "service_category": booking.service_category,
                "booking_date": booking.booking_date,
                "booking_time": booking.booking_time,
                "duration": booking.duration,
                "additional_requirements": booking.additional_requirements,
            }
        )


class AdminBookingStatusView(APIView):
    """Admin-only endpoint to update booking status directly."""

    permission_classes = [IsAdminRole]

    def patch(self, request, booking_id):
        booking = _get_booking_or_404(booking_id)
        if not booking:
            return Response({"detail": "Booking not found."}, status=status.HTTP_404_NOT_FOUND)

        new_status = request.data.get("status")
        valid_statuses = {choice[0] for choice in Booking.STATUS_CHOICES}
        if new_status not in valid_statuses:
            return Response(
                {"detail": f"Status must be one of: {', '.join(sorted(valid_statuses))}."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        booking.status = new_status
        if new_status == Booking.STATUS_ACCEPTED and not booking.accepted_at:
            booking.accepted_at = timezone.now()
        if new_status == Booking.STATUS_COMPLETED and not booking.completed_at:
            booking.completed_at = timezone.now()
        booking.save()

        create_user_notification(
            user=booking.customer,
            title=f"Booking {new_status}",
            message=f"Administrator updated booking {booking.booking_id} ({booking.service_category}) to {new_status}.",
            notification_type="status",
            booking=booking,
        )
        log_platform_activity(
            category="Bookings",
            actor=request.user.email,
            action=f"Updated Booking to {new_status}",
            details=f"{booking.booking_id} • {booking.service_category}",
        )

        return Response(AdminBookingSerializer(booking).data, status=status.HTTP_200_OK)

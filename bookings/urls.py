"""URL routing for bookings API."""

from django.urls import path
from .views import (
    AcceptBookingView,
    AdminBookingStatusView,
    AuthorizedCustomerDetailsView,
    BookingDetailView,
    BookingListCreateView,
    CancelBookingView,
    CompleteBookingView,
    RejectBookingView,
)

urlpatterns = [
    path("", BookingListCreateView.as_view(), name="api-bookings-list-create"),
    path("admin/<str:booking_id>/status/", AdminBookingStatusView.as_view(), name="api-admin-booking-status"),
    path("<str:booking_id>/", BookingDetailView.as_view(), name="api-booking-detail"),
    path("<str:booking_id>/accept/", AcceptBookingView.as_view(), name="api-booking-accept"),
    path("<str:booking_id>/reject/", RejectBookingView.as_view(), name="api-booking-reject"),
    path("<str:booking_id>/complete/", CompleteBookingView.as_view(), name="api-booking-complete"),
    path("<str:booking_id>/cancel/", CancelBookingView.as_view(), name="api-booking-cancel"),
    path(
        "<str:booking_id>/customer-details/",
        AuthorizedCustomerDetailsView.as_view(),
        name="api-booking-customer-details",
    ),
]

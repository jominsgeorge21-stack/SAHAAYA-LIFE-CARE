"""URL routing for accounts API."""

from django.urls import path
from .views import (
    AdminCustomerDetailView,
    AdminCustomerListView,
    ChangePasswordView,
    LoginView,
    LogoutView,
    ProfileView,
    RegisterView,
    SessionStatusView,
)

urlpatterns = [
    path("register/", RegisterView.as_view(), name="api-register"),
    path("login/", LoginView.as_view(), name="api-login"),
    path("logout/", LogoutView.as_view(), name="api-logout"),
    path("session-token/", SessionStatusView.as_view(), name="api-session-token"),
    path("change-password/", ChangePasswordView.as_view(), name="api-change-password"),
    path("profile/", ProfileView.as_view(), name="api-profile"),
    path("admin/customers/", AdminCustomerListView.as_view(), name="api-admin-customers"),
    path("admin/customers/<int:pk>/", AdminCustomerDetailView.as_view(), name="api-admin-customer-detail"),
]

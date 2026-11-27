"""Root URL configuration for SAHAAYA backend APIs and frontend pages."""

from django.conf import settings
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.generic import RedirectView
from django.views.static import serve

from .views import serve_frontend_page

urlpatterns = [
    path("admin/", admin.site.urls),
    # REST API endpoints for all 5 applications
    path("api/accounts/", include("accounts.urls")),
    path("api/assistants/", include("assistants.urls")),
    path("api/bookings/", include("bookings.urls")),
    path("api/notifications/", include("notifications.urls")),
    path("api/reports/", include("reports.urls")),
    # Frontend HTML pages
    path("favicon.ico", RedirectView.as_view(url="/static/images/logo.png", permanent=True)),
    path("", serve_frontend_page, {"page_name": "index.html"}, name="home"),
    path("index.html", serve_frontend_page, {"page_name": "index.html"}, name="home-html"),
    path("login.html", serve_frontend_page, {"page_name": "login.html"}, name="login-html"),
    path("register.html", serve_frontend_page, {"page_name": "register.html"}, name="register-html"),
    path("booking.html", serve_frontend_page, {"page_name": "booking.html"}, name="booking-html"),
    path(
        "customer-dashboard.html",
        serve_frontend_page,
        {"page_name": "customer-dashboard.html"},
        name="customer-dashboard-html",
    ),
    path(
        "assistant-dashboard.html",
        serve_frontend_page,
        {"page_name": "assistant-dashboard.html"},
        name="assistant-dashboard-html",
    ),
    path(
        "admin-dashboard.html",
        serve_frontend_page,
        {"page_name": "admin-dashboard.html"},
        name="admin-dashboard-html",
    ),
    path("reports.html", serve_frontend_page, {"page_name": "reports.html"}, name="reports-html"),
]

if settings.DEBUG:
    urlpatterns += [
        re_path(r"^css/(?P<path>.*)$", serve, {"document_root": settings.BASE_DIR / "css"}),
        re_path(r"^js/(?P<path>.*)$", serve, {"document_root": settings.BASE_DIR / "js"}),
        re_path(r"^images/(?P<path>.*)$", serve, {"document_root": settings.BASE_DIR / "images"}),
    ]

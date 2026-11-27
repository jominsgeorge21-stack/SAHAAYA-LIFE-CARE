"""Views serving the SAHAAYA HTML frontend pages directly from Django."""

from django.conf import settings
from django.http import FileResponse, Http404
from django.views.decorators.csrf import ensure_csrf_cookie


ALLOWED_HTML_PAGES = {
    "index.html",
    "login.html",
    "register.html",
    "booking.html",
    "customer-dashboard.html",
    "assistant-dashboard.html",
    "admin-dashboard.html",
    "reports.html",
}


@ensure_csrf_cookie
def serve_frontend_page(request, page_name="index.html"):
    """Serve allowed HTML pages cleanly without exposing arbitrary files."""
    if page_name not in ALLOWED_HTML_PAGES:
        raise Http404("Page not found")
    file_path = settings.BASE_DIR / page_name
    if not file_path.is_file():
        raise Http404("Page not found")
    response = FileResponse(open(file_path, "rb"), content_type="text/html; charset=utf-8")
    response["Cache-Control"] = "no-cache, must-revalidate"
    return response

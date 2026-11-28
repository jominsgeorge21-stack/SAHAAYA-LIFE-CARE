"""
Django settings for the SAHAAYA Personal Assistant Booking System.
"""

from pathlib import Path
import os

import dj_database_url
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

IS_VERCEL = os.environ.get("VERCEL", "").lower() in {"1", "true"}
DEFAULT_DEBUG = "False" if IS_VERCEL else "True"
DEBUG = os.environ.get(
    "DEBUG",
    os.environ.get("SAHAAYA_DEBUG", DEFAULT_DEBUG),
).strip().lower() in {"1", "true", "yes"}
if IS_VERCEL:
    DEBUG = False

SECRET_KEY = os.environ.get("SAHAAYA_SECRET_KEY")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("Set SAHAAYA_SECRET_KEY when DEBUG is disabled.")
    SECRET_KEY = "sahaaya-dev-key-change-in-production-7f9a3e2c8b1d405f"

ALLOWED_HOSTS = [
    host.strip()
    for host in os.environ.get(
        "SAHAAYA_ALLOWED_HOSTS",
        "127.0.0.1,localhost,sahaaya-life-care.vercel.app",
    ).split(",")
    if host.strip()
]
if IS_VERCEL:
    for vercel_host in (
        os.environ.get("VERCEL_URL"),
        os.environ.get("VERCEL_BRANCH_URL"),
        os.environ.get("VERCEL_PROJECT_PRODUCTION_URL"),
        "sahaaya-life-care.vercel.app",
    ):
        if vercel_host and vercel_host not in ALLOWED_HOSTS:
            ALLOWED_HOSTS.append(vercel_host)

RENDER_EXTERNAL_HOSTNAME = os.environ.get("RENDER_EXTERNAL_HOSTNAME")
if RENDER_EXTERNAL_HOSTNAME and RENDER_EXTERNAL_HOSTNAME not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(RENDER_EXTERNAL_HOSTNAME)

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third-party apps
    "rest_framework",
    "rest_framework.authtoken",
    "corsheaders",
    # SAHAAYA domain applications
    "accounts.apps.AccountsConfig",
    "assistants.apps.AssistantsConfig",
    "bookings.apps.BookingsConfig",
    "notifications.apps.NotificationsConfig",
    "reports.apps.ReportsConfig",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "sahaaya_backend.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "sahaaya_backend.wsgi.application"
ASGI_APPLICATION = "sahaaya_backend.asgi.application"

DATABASE_URL = os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL")
if not DATABASE_URL and (IS_VERCEL or not DEBUG):
    raise ImproperlyConfigured(
        "Set DATABASE_URL (or POSTGRES_URL) to a persistent PostgreSQL database "
        "when DEBUG is disabled or running on Vercel."
    )

if DATABASE_URL:
    DATABASES = {
        "default": dj_database_url.parse(
            DATABASE_URL,
            conn_max_age=0 if IS_VERCEL else 600,
            conn_health_checks=True,
            ssl_require=IS_VERCEL,
        )
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Kolkata"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATICFILES_DIRS = [
    ("css", BASE_DIR / "css"),
    ("js", BASE_DIR / "js"),
    ("images", BASE_DIR / "images"),
]
STATIC_ROOT = BASE_DIR / "staticfiles"
WHITENOISE_ROOT = str(STATIC_ROOT)
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage",
    },
}

if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.TokenAuthentication",
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
}

CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "SAHAAYA_CORS_ALLOWED_ORIGINS",
        (
            "http://127.0.0.1:3000,http://localhost:3000,"
            "http://127.0.0.1:5173,http://localhost:5173,"
            "http://127.0.0.1:5500,http://localhost:5500,"
            "http://127.0.0.1:5501,http://localhost:5501"
        ),
    ).split(",")
    if origin.strip()
]
CORS_ALLOW_CREDENTIALS = False
CSRF_TRUSTED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "SAHAAYA_CSRF_TRUSTED_ORIGINS",
        (
            "http://127.0.0.1:8000,http://localhost:8000,"
            "http://127.0.0.1:8080,http://localhost:8080,"
            "http://127.0.0.1:5500,http://localhost:5500"
        ),
    ).split(",")
    if origin.strip()
]
if RENDER_EXTERNAL_HOSTNAME:
    render_origin = f"https://{RENDER_EXTERNAL_HOSTNAME}"
    if render_origin not in CSRF_TRUSTED_ORIGINS:
        CSRF_TRUSTED_ORIGINS.append(render_origin)

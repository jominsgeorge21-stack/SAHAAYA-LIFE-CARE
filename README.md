# SAHAAYA-LIFE-CARE — Personal Assistant Booking System

> **"More Than Assistance, A Touch of Care."**

SAHAAYA is a full-stack final-year engineering web project connecting clients with verified personal assistants for everyday support — daily errands, elder & companion care, appointment escorting, scheduling & administration, home organization, and event assistance.

The platform is built with **HTML5**, **CSS3**, **Vanilla JavaScript**, **Python**, **Django**, and **Django REST Framework** using a Navy Blue, Sky Blue, White, and Light Grey design theme. Local development uses SQLite; hosted deployments use PostgreSQL. It initializes with no fake users or bookings and generates dynamic PDF reports with **ReportLab**.

---

## Project Architecture & File Structure

```text
SAHAAYA/Sahaaya Website/
│
├── manage.py                       # Django CLI entrypoint
├── requirements.txt                # Pinned Python dependencies (Django, DRF, CORS, ReportLab, Pillow)
├── db.sqlite3                      # SQLite database (unseeded — zero fake users or bookings)
│
├── sahaaya_backend/                # Core Django project configuration
│   ├── settings.py                 # AUTH_USER_MODEL, DRF Token + Session Auth, SQLite, CORS
│   ├── urls.py                     # Routes /api/* endpoints, HTML frontend pages & static assets
│   └── views.py                    # Direct HTML page serving inside Django
│
├── accounts/                       # User authentication, custom roles & customer oversight
│   ├── models.py                   # Custom User (customer | assistant | admin), CustomerProfile
│   ├── permissions.py              # IsCustomer, IsAssistant, IsAdminRole, IsCustomerOrAdmin
│   ├── serializers.py              # PublicRegistrationSerializer, LoginSerializer, UserProfileSerializer
│   ├── views.py                    # Register, Login, Logout, Profile, Admin Customer CRUD
│   ├── urls.py                     # /api/accounts/*
│   └── tests.py                    # Role, auth & public admin block security tests
│
├── assistants/                     # Personal Assistant directory, availability & admin verification
│   ├── models.py                   # AssistantProfile (services, experience, availability, approval)
│   ├── serializers.py              # PublicAssistantSerializer (strips phone/email), Self & Admin serializers
│   ├── views.py                    # Search/filter directory, /me/, admin approve/reject
│   └── urls.py                     # /api/assistants/*
│
├── bookings/                       # Personal Assistant booking lifecycle & privacy engine
│   ├── models.py                   # Booking model with unique SAH-YYYYMMDD-XXXX Booking IDs
│   ├── serializers.py              # Date/time validation, strict phone withholding, dynamic WhatsApp/SMS/Call links
│   ├── views.py                    # Create/list, Accept, Reject, Complete, Cancel, Authorized Customer Details
│   ├── urls.py                     # /api/bookings/*
│   └── tests.py                    # Booking validation, privacy gate & lifecycle workflow tests
│
├── notifications/                  # Persistent alerts, contact inquiries, audit log & platform settings
│   ├── models.py                   # Notification (read/unread), Feedback, ActivityLog, PlatformSettings
│   ├── services.py                 # Event helpers for notifications and audit logging
│   ├── serializers.py              # Notification, Feedback, ActivityLog, PlatformSettings serializers
│   ├── views.py                    # User inbox, mark-read, public feedback POST, admin moderation & settings
│   └── urls.py                     # /api/notifications/*
│
├── reports/                        # Role-restricted analytics JSON & PDF report generation
│   ├── models.py                   # ReportLog audit trail
│   ├── pdf_generator.py            # ReportLab navy/sky-blue SAHAAYA PDF report builder
│   ├── views.py                    # Customer, Assistant, Admin JSON summaries & PDF exports
│   ├── urls.py                     # /api/reports/*
│   └── tests.py                    # Role-based report access & PDF response verification
│
├── index.html                      # Public homepage (Hero, About, Services, How It Works, Contact, Footer)
├── login.html                      # Role-based login portal (Customer, Personal Assistant, Admin)
├── register.html                   # Registration for Customer & Personal Assistant only (Admin blocked)
├── booking.html                    # Booking form, unique Booking ID preview, live status & confirmation links
├── customer-dashboard.html         # Customer portal (KPIs, assistant search, bookings, notifications, reports)
├── assistant-dashboard.html        # Assistant portal (requests accept/reject, authorized customer details, availability)
├── admin-dashboard.html            # Admin Console (customers, assistants, approvals, bookings, reports, feedback)
├── reports.html                    # Unified role-aware Reports & CSV/PDF/Print Center
│
├── css/
│   ├── style.css                   # Design tokens, homepage, auth, booking & confirmation UI
│   ├── dashboard.css               # Dashboard layout, KPI cards, tables, request cards & status badges
│   └── responsive.css              # Responsive breakpoints and print styles
│
├── js/
│   ├── static-fallback.js          # Client-side localStorage REST adapter for static hosts (Netlify)
│   ├── api.js                      # Shared REST client (Token Auth header, auto static fallback, PDF download)
│   ├── main.js                     # Homepage UI navigation, filters, tabs, FAQ & contact API submission
│   ├── auth.js                     # Registration/login validation & Django auth integration
│   ├── booking.js                  # Booking API helper & dynamic WhatsApp/SMS/Call confirmation links
│   ├── chatbot.js                  # Interactive "How to Book" guide chatbot & live assistant availability
│   ├── notifications.js            # Notifications, feedback & activity API helpers
│   └── dashboard.js                # Async Customer, Assistant, Admin & Reports page controllers
│
└── images/                         # Brand logo, hero, about & service category photography
```

---

## Security & Privacy Rules

1. **Public Admin Block:** `POST /api/accounts/register/` rejects `role: "admin"` with HTTP `403 Forbidden`. Administrators are provisioned strictly via `python manage.py createsuperuser` (or Django Admin).
2. **Pre-Acceptance Phone Privacy:**
   - `GET /api/assistants/` (`PublicAssistantSerializer`) strips phone numbers and emails completely.
   - `GET /api/bookings/` (`CustomerBookingSerializer`) returns `assistant_phone: null` and `contact_links: null` while status is `Pending`, `Rejected`, or `Cancelled`.
   - Upon **Accept** (`Accepted`), Django unlocks `assistant_phone` and dynamically generates prefilled `wa.me`, `sms:`, and `tel:` links (without pretending automated messages are dispatched server-side).
3. **Authorized Customer Details Only:** `GET /api/bookings/<booking_id>/customer-details/` returns HTTP `403` unless the booking is assigned to that Personal Assistant with status `Accepted` or `Completed`.
4. **Input & Date Validation:** Rejects booking dates/times in the past, blocks non-eligible cancellations (`Accepted`/`Completed`), prevents rejected assistants from logging in, and restricts `/api/reports/*` PDF/JSON routes by role.

---

## Running Locally (Django + SQLite)

### 1. Activate Virtual Environment & Install Dependencies
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

### 2. Apply SQLite Migrations & Start Server
```powershell
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py runserver
```

Open **http://127.0.0.1:8000/** in your browser. Both the HTML/CSS/JS frontend pages and all REST API endpoints run cleanly from the same Django server.

### 3. Create an Administrator Account (Optional, No Fake Data)
Because public Admin registration is intentionally disabled, create your Admin user via Django CLI when ready to inspect `admin-dashboard.html`:
```powershell
.\.venv\Scripts\python.exe manage.py createsuperuser
```

### 4. Run Automated Tests
```powershell
.\.venv\Scripts\python.exe manage.py test
```

---

## Deploying the Full Application to Render

The included `render.yaml` deploys the Django site and a PostgreSQL database together.
Open Render, create a **Blueprint**, and connect this repository. The generated
`onrender.com` site serves both the frontend and API, so registration and account data
are shared through PostgreSQL. Render generates `SAHAAYA_SECRET_KEY` for the service;
no credentials belong in this repository.

The Blueprint uses Render's free plans for evaluation. Free web services sleep after
inactivity, and free PostgreSQL databases expire after 30 days; do not use those plans
for long-term or production data. Upgrade the database and service in Render for
persistent production hosting.

For an independently hosted frontend, set `SAHAAYA_CORS_ALLOWED_ORIGINS` on the Django
service to the frontend's exact origin and configure `SAHAAYA_API_BASE` in the frontend
to the Django service URL.

## Deploying the Django App on Vercel with Neon

Vercel's filesystem is not persistent, so configure a hosted PostgreSQL database rather
than relying on the local SQLite fallback. In Vercel project settings, add:

- `DATABASE_URL` (or `POSTGRES_URL`): Neon's pooled PostgreSQL connection URL.
- `SAHAAYA_SECRET_KEY`: a long, unique secret for this deployment.
- `DEBUG`: `false`.

The app enforces TLS and disables persistent Django database connections on Vercel.
Run `python manage.py migrate` against the configured Neon database before serving
registration or login requests. If the database URL is missing in production, Django
fails at startup instead of silently using ephemeral SQLite storage.

## Deploying to Netlify (Static Mode vs. Live Django Backend)

- **Standalone Static Deployment (Netlify / Static Hosting):** When deployed as static HTML/CSS/JS without a Python/Django server, `js/api.js` automatically detects non-JSON HTTP `404` / unreachable `/api/...` responses on non-local hosts and falls back transparently to `js/static-fallback.js` using browser `localStorage` (starting with zero preloaded fake accounts or bookings).
  - Customers and Personal Assistants can register, sign in, book services, approve/reject/complete bookings, reveal post-acceptance `wa.me`/`sms:`/`tel:` contact links, submit feedback, and download valid binary `%PDF-1.4` reports directly in the browser.
  - Note: Because static mode stores records per browser in `localStorage` without a shared server, public Admin sign-in returns HTTP `403` explaining that the Admin console requires a connected Django backend.
- **Connecting Netlify to a Hosted Django Backend:** Set `SAHAAYA_CORS_ALLOWED_ORIGINS` on the backend to the frontend's exact origin, then set either `<meta name="sahaaya-api-base" content="https://your-django-api.example.com">` in the HTML `<head>` or `window.SAHAAYA_API_BASE` / `localStorage.setItem("sahaaya_api_base", ...)` so live browser traffic routes to your shared PostgreSQL backend.

---

## REST API Overview

- **Accounts (`/api/accounts/`)**: `register/`, `login/`, `logout/`, `profile/`, `admin/customers/`, `admin/customers/<id>/`
- **Assistants (`/api/assistants/`)**: `""` (search/filter), `me/`, `admin/`, `admin/<user_id>/<approve|reject>/`
- **Bookings (`/api/bookings/`)**: `""` (list/create), `<booking_id>/`, `<booking_id>/accept/`, `<booking_id>/reject/`, `<booking_id>/complete/`, `<booking_id>/cancel/`, `<booking_id>/customer-details/`, `admin/<booking_id>/status/`
- **Notifications & Admin Governance (`/api/notifications/`)**: `""`, `<id>/read/`, `mark-all-read/`, `clear/`, `feedback/`, `admin/feedback/`, `admin/feedback/<feedback_id>/`, `admin/activity/`, `admin/settings/`
- **Reports (`/api/reports/`)**: `summary/`, `customer/`, `customer/pdf/`, `assistant/`, `assistant/pdf/`, `admin/`, `admin/pdf/?scope=bookings|customers|assistants`

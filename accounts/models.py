"""Custom User and CustomerProfile models for SAHAAYA."""

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models


class UserManager(BaseUserManager):
    """Custom manager using email as the unique authentication identifier."""

    def create_user(self, email, password=None, role="customer", **extra_fields):
        if not email:
            raise ValueError("An email address is required.")
        normalized_email = self.normalize_email(email).lower()
        normalized_role = (role or "customer").lower()

        if normalized_role == "admin" and not extra_fields.pop("_allow_admin_creation", False):
            raise ValueError("Admin accounts cannot be created through public registration.")

        user = self.model(email=normalized_email, role=normalized_role, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("full_name", "Platform Administrator")
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("is_active", True)
        extra_fields["_allow_admin_creation"] = True

        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")

        return self.create_user(email=email, password=password, role="admin", **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    """Unified SAHAAYA user account supporting Customer, Personal Assistant, and Admin roles."""

    ROLE_CUSTOMER = "customer"
    ROLE_ASSISTANT = "assistant"
    ROLE_ADMIN = "admin"

    ROLE_CHOICES = [
        (ROLE_CUSTOMER, "Customer"),
        (ROLE_ASSISTANT, "Personal Assistant"),
        (ROLE_ADMIN, "Admin"),
    ]

    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=25, blank=True)
    location = models.CharField(max_length=150, blank=True)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default=ROLE_CUSTOMER)

    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    date_joined = models.DateTimeField(auto_now_add=True)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["full_name"]

    class Meta:
        ordering = ["-date_joined"]

    def __str__(self):
        return f"{self.full_name} ({self.email} — {self.role})"


class CustomerProfile(models.Model):
    """Customer preferences and notification settings (1:1 with User)."""

    user = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name="customer_profile",
    )
    preferred_service = models.CharField(max_length=100, blank=True)
    booking_notifications = models.BooleanField(default=True)
    reminder_notifications = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"CustomerProfile({self.user.email})"

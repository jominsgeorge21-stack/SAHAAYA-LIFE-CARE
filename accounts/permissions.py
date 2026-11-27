"""Role-based DRF permission classes for SAHAAYA."""

from rest_framework.permissions import BasePermission


class IsCustomer(BasePermission):
    """Allows access strictly to authenticated Customers."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == "customer"
        )


class IsAssistant(BasePermission):
    """Allows access strictly to authenticated Personal Assistants."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == "assistant"
        )


class IsAdminRole(BasePermission):
    """Allows access strictly to authenticated Administrators."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and (request.user.role == "admin" or request.user.is_superuser)
        )


class IsCustomerOrAdmin(BasePermission):
    """Allows access to authenticated Customers or Administrators."""

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and (request.user.role in {"customer", "admin"} or request.user.is_superuser)
        )

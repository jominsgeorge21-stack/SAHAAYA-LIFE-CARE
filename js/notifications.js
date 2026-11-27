/* ==========================================================================
   SAHAAYA — Notifications, Feedback & Activity Log API Client
   Script: js/notifications.js
   Backed by Django REST API endpoints (/api/notifications/...).
   ========================================================================== */

(() => {
  "use strict";

  async function fetchNotifications(unreadOnly = false) {
    const query = unreadOnly ? "?unread=true" : "";
    return window.SahaayaAPI.request(`/api/notifications/${query}`);
  }

  async function markAsRead(notificationId) {
    return window.SahaayaAPI.request(`/api/notifications/${notificationId}/read/`, {
      method: "POST"
    });
  }

  async function markAllRead() {
    return window.SahaayaAPI.request("/api/notifications/mark-all-read/", {
      method: "POST"
    });
  }

  async function clearAll() {
    return window.SahaayaAPI.request("/api/notifications/clear/", {
      method: "DELETE"
    });
  }

  async function submitFeedback({ name, email, topic = "General Support", message }) {
    return window.SahaayaAPI.request("/api/notifications/feedback/", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify({
        sender_name: name,
        sender_email: email,
        topic,
        message
      })
    });
  }

  async function fetchAdminFeedback({ status = "", search = "" } = {}) {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (search) params.set("search", search);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return window.SahaayaAPI.request(`/api/notifications/admin/feedback/${qs}`);
  }

  async function updateFeedbackStatus(feedbackId, status) {
    return window.SahaayaAPI.request(`/api/notifications/admin/feedback/${encodeURIComponent(feedbackId)}/`, {
      method: "PATCH",
      body: JSON.stringify({ status })
    });
  }

  async function deleteFeedback(feedbackId) {
    return window.SahaayaAPI.request(`/api/notifications/admin/feedback/${encodeURIComponent(feedbackId)}/`, {
      method: "DELETE"
    });
  }

  async function fetchAdminActivity({ category = "", search = "" } = {}) {
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (search) params.set("search", search);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return window.SahaayaAPI.request(`/api/notifications/admin/activity/${qs}`);
  }

  async function clearAdminActivity() {
    return window.SahaayaAPI.request("/api/notifications/admin/activity/", {
      method: "DELETE"
    });
  }

  async function fetchAdminSettings() {
    return window.SahaayaAPI.request("/api/notifications/admin/settings/");
  }

  async function updateAdminSettings(payload) {
    return window.SahaayaAPI.request("/api/notifications/admin/settings/", {
      method: "PATCH",
      body: JSON.stringify(payload)
    });
  }

  function formatTimestamp(isoString) {
    try {
      const date = new Date(isoString);
      return date.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch {
      return "Just now";
    }
  }

  window.SahaayaNotifications = {
    fetchNotifications,
    markAsRead,
    markAllRead,
    clearAll,
    formatTimestamp
  };

  window.SahaayaFeedback = {
    submitFeedback,
    fetchAdminFeedback,
    updateFeedbackStatus,
    deleteFeedback
  };

  window.SahaayaActivity = {
    fetchAdminActivity,
    clearAdminActivity,
    fetchAdminSettings,
    updateAdminSettings
  };
})();

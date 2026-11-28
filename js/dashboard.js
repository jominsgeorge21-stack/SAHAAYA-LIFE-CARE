/* ==========================================================================
   SAHAAYA — Unified Customer, Assistant, Admin & Reports Controller
   Script: js/dashboard.js
   Connects customer-dashboard.html, assistant-dashboard.html,
   admin-dashboard.html, and reports.html to Django REST API endpoints.
   Zero fake users or fake bookings are preloaded.
   ========================================================================== */

(() => {
  "use strict";

  /* ---------- 1. Shared Utilities & API Helpers ---------- */
  let toastTimer = null;

  function showToast(message) {
    const dashToast = document.getElementById("dashToast");
    if (!dashToast) return;
    dashToast.textContent = message;
    dashToast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      dashToast.classList.remove("show");
    }, 3600);
  }

  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text == null ? "" : String(text);
    return div.innerHTML;
  }

  function getInitials(name) {
    return (name || "SA")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "SA";
  }

  function statusBadgeClass(status) {
    const normalized = String(status || "").toLowerCase();
    const classMap = {
      pending: "status-pending",
      accepted: "status-accepted",
      confirmed: "status-confirmed",
      completed: "status-completed",
      cancelled: "status-cancelled",
      rejected: "status-rejected",
      approved: "status-approved",
      open: "status-open",
      reviewed: "status-reviewed",
      resolved: "status-resolved"
    };
    return classMap[normalized] || "status-pending";
  }

  function buildStatusPillHtml(status) {
    return `<span class="status-badge ${statusBadgeClass(status)}">${escapeHtml(status)}</span>`;
  }

  function isValidPhone(phone) {
    const cleaned = String(phone || "").replace(/[\s\-().]/g, "");
    return /^\+?\d{10,15}$/.test(cleaned);
  }

  function isValidPastTimeError(dateStr, timeStr) {
    if (window.SahaayaBookings.isPastDate(dateStr)) {
      return "Booking dates in the past are not allowed.";
    }
    if (window.SahaayaBookings.isPastDateTime(dateStr, timeStr)) {
      return "Please choose a future time for today's date.";
    }
    return "";
  }

  function getAuthContext() {
    const token = window.SahaayaAPI ? window.SahaayaAPI.getToken() : "";
    const session = window.SahaayaAPI ? window.SahaayaAPI.getSession() : null;
    return { token, session };
  }

  async function syncSessionIfMissing(expectedRole = "") {
    const current = getAuthContext();
    if (current.token && current.session && (!expectedRole || current.session.role === expectedRole)) {
      return;
    }
    try {
      const synced = await window.SahaayaAPI.request("/api/accounts/session-token/", {
        skipAuth: true
      });
      if (
        synced &&
        synced.authenticated &&
        synced.token &&
        synced.user &&
        (!expectedRole || synced.user.role === expectedRole)
      ) {
        window.SahaayaAPI.setAuthSession(synced.token, synced.user);
      }
    } catch {
      // Ignore network/session errors when unauthenticated
    }
  }

  async function performLogout() {
    try {
      if (window.SahaayaAPI) {
        await window.SahaayaAPI.request("/api/accounts/logout/", { method: "POST" });
      }
    } catch {
      // Ignore network/token errors during logout cleanup
    } finally {
      if (window.SahaayaAPI) {
        window.SahaayaAPI.clearAuthSession();
      }
      window.location.assign("login.html");
    }
  }

  function bindChangePasswordForm() {
    const form = document.getElementById("changePasswordForm");
    if (!form) return;

    const currentPassword = document.getElementById("currentPassword");
    const newPassword = document.getElementById("newPassword");
    const confirmPassword = document.getElementById("confirmNewPassword");
    const feedback = document.getElementById("changePasswordFeedback");
    const submitButton = form.querySelector('button[type="submit"]');

    function showFeedback(message, state) {
      if (!feedback) return;
      feedback.textContent = message;
      feedback.classList.remove("success", "error");
      feedback.classList.add("show", state);
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!currentPassword || !newPassword || !confirmPassword) return;

      const currentValue = currentPassword.value;
      const newValue = newPassword.value;
      const confirmValue = confirmPassword.value;

      if (!currentValue) {
        showFeedback("Enter your current password.", "error");
        return;
      }
      if (newValue.length < 8 || !/[A-Za-z]/.test(newValue) || !/\d/.test(newValue)) {
        showFeedback("Use at least 8 characters with a letter and a number.", "error");
        return;
      }
      if (newValue !== confirmValue) {
        showFeedback("New passwords do not match.", "error");
        return;
      }

      if (submitButton) submitButton.disabled = true;
      try {
        const result = await window.SahaayaAPI.request("/api/accounts/change-password/", {
          method: "POST",
          body: JSON.stringify({
            current_password: currentValue,
            new_password: newValue,
            confirm_password: confirmValue
          })
        });
        const session = window.SahaayaAPI.getSession();
        if (result.token && session) {
          window.SahaayaAPI.setAuthSession(result.token, session);
        }
        form.reset();
        showFeedback(result.message || "Password changed successfully.", "success");
        showToast("Password changed successfully.");
      } catch (err) {
        showFeedback(err.message || "Unable to change password.", "error");
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });
  }

  bindChangePasswordForm();

  function setMinBookingDates(selectors) {
    const todayISO = window.SahaayaBookings.getTodayLocalISO();
    selectors.forEach((id) => {
      const input = document.getElementById(id);
      if (input) input.min = todayISO;
    });
  }

  function downloadCsvRows(headers, rows, filename) {
    const csvLines = [headers.join(",")];
    rows.forEach((row) => {
      csvLines.push(
        row
          .map((cell) => `"${String(cell == null ? "" : cell).replace(/"/g, '""')}"`)
          .join(",")
      );
    });
    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function exportBookingsCsv(bookings, filename) {
    if (!bookings || bookings.length === 0) {
      showToast("No bookings available to export yet.");
      return;
    }
    const headers = [
      "Booking ID",
      "Customer",
      "Service Category",
      "Assistant",
      "Date",
      "Time",
      "Duration",
      "Location",
      "Status"
    ];
    const rows = bookings.map((b) => [
      b.booking_id,
      b.customer_name,
      b.service_category,
      b.assistant_name || "Open Request",
      b.booking_date,
      b.booking_time,
      b.duration || "",
      b.location || "",
      b.status
    ]);
    downloadCsvRows(headers, rows, filename);
    showToast("CSV report downloaded.");
  }

  async function triggerPdfDownload(apiPath, filename, buttonEl) {
    const originalText = buttonEl ? buttonEl.textContent : "";
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = "Generating PDF...";
    }
    try {
      await window.SahaayaAPI.downloadPdf(apiPath, filename);
      showToast("PDF report downloaded.");
    } catch (err) {
      showToast(err.message || "Unable to generate PDF report.");
    } finally {
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = originalText;
      }
    }
  }

  function renderServiceBreakdownChart(containerEl, bookings) {
    if (!containerEl) return;

    if (!bookings || bookings.length === 0) {
      containerEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="20" x2="18" y2="10"></line>
              <line x1="12" y1="20" x2="12" y2="4"></line>
              <line x1="6" y1="20" x2="6" y2="14"></line>
            </svg>
          </div>
          <h3>No Booking Activity Recorded Yet</h3>
          <p>Service breakdown statistics will appear automatically once bookings are saved.</p>
        </div>
      `;
      return;
    }

    const serviceCounts = {};
    window.SahaayaBookings.SERVICE_CATEGORIES.forEach((srv) => {
      serviceCounts[srv] = 0;
    });
    bookings.forEach((b) => {
      const srv = b.service_category || "Other";
      serviceCounts[srv] = (serviceCounts[srv] || 0) + 1;
    });

    containerEl.innerHTML = `
      <div class="breakdown-list">
        ${Object.entries(serviceCounts)
          .map(([serviceName, count]) => {
            const pct = Math.round((count / bookings.length) * 100);
            return `
              <div class="breakdown-row">
                <span>${escapeHtml(serviceName)}</span>
                <div class="breakdown-bar-track">
                  <div class="breakdown-bar-fill" style="width: ${pct}%;"></div>
                </div>
                <strong>${count}</strong>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function setupSharedShell(viewMeta, expectedRole, fallbackName, fallbackRoleLabel) {
    const { token, session } = getAuthContext();
    const isAuthorized = Boolean(token && session && session.role === expectedRole);
    const activeName = session && session.fullName ? session.fullName : fallbackName;

    const sidebar = document.getElementById("dashboardSidebar");
    const sidebarOverlay = document.getElementById("sidebarOverlay");
    const sidebarToggle = document.getElementById("sidebarToggle");
    const sidebarClose = document.getElementById("sidebarClose");
    const sidebarLinks = document.querySelectorAll(".sidebar-link[data-view]");
    const dashViews = document.querySelectorAll(".dash-view");

    const topbarTitle = document.getElementById("topbarTitle");
    const topbarSubtitle = document.getElementById("topbarSubtitle");
    const topbarUserName = document.getElementById("topbarUserName");
    const topbarUserRole = document.getElementById("topbarUserRole");
    const topbarUserAvatar = document.getElementById("topbarUserAvatar");
    const sessionBanner = document.getElementById("sessionBanner");
    const sessionBannerMsg = document.getElementById("sessionBannerMsg");

    if (topbarUserName) topbarUserName.textContent = activeName;
    if (topbarUserAvatar) topbarUserAvatar.textContent = getInitials(activeName);

    if (topbarUserRole) {
      if (isAuthorized) {
        topbarUserRole.textContent = fallbackRoleLabel;
      } else if (session && session.role) {
        topbarUserRole.textContent = `Signed in (${session.role})`;
      } else {
        topbarUserRole.textContent = "Guest Preview";
      }
    }

    if (!isAuthorized && sessionBanner && sessionBannerMsg) {
      sessionBanner.classList.remove("is-hidden");
      sessionBannerMsg.textContent =
        session && session.role
          ? `You are signed in as "${session.role}". Sign in with a ${fallbackRoleLabel} account to access personal records.`
          : `No active ${fallbackRoleLabel} session detected. Sign in via Login or create an account to load live records.`;
    } else if (isAuthorized && sessionBanner) {
      sessionBanner.classList.add("is-hidden");
    }

    function closeSidebar() {
      if (sidebar) sidebar.classList.remove("open");
      if (sidebarOverlay) sidebarOverlay.classList.remove("open");
    }

    function openSidebar() {
      if (sidebar) sidebar.classList.add("open");
      if (sidebarOverlay) sidebarOverlay.classList.add("open");
    }

    function switchView(viewName) {
      const targetId = `view-${viewName}`;
      const targetEl = document.getElementById(targetId);
      if (!targetEl) return;

      dashViews.forEach((v) => v.classList.toggle("active", v.id === targetId));
      sidebarLinks.forEach((link) => {
        const isActive = link.dataset.view === viewName;
        link.classList.toggle("active", isActive);
        link.setAttribute("aria-current", isActive ? "page" : "false");
      });

      const meta = viewMeta[viewName];
      if (meta) {
        if (topbarTitle) topbarTitle.textContent = meta.title;
        if (topbarSubtitle) topbarSubtitle.textContent = meta.subtitle;
      }

      closeSidebar();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    sidebarLinks.forEach((link) => {
      link.addEventListener("click", () => switchView(link.dataset.view));
    });

    document.querySelectorAll("[data-go-view]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.goView));
    });

    if (sidebarToggle) sidebarToggle.addEventListener("click", openSidebar);
    if (sidebarClose) sidebarClose.addEventListener("click", closeSidebar);
    if (sidebarOverlay) sidebarOverlay.addEventListener("click", closeSidebar);

    const topbarNotifBtn = document.getElementById("topbarNotifBtn");
    if (topbarNotifBtn) {
      topbarNotifBtn.addEventListener("click", () => switchView("notifications"));
    }

    const logoutBtn = document.getElementById("logoutBtn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", performLogout);
    }

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeSidebar();
    });

    return {
      isAuthorized,
      token,
      session,
      activeName,
      topbarUserName,
      topbarUserAvatar,
      switchView
    };
  }

  function renderNotificationWidgets({
    notifications,
    unreadCount,
    ovNotifsEl,
    fullNotifsEl,
    filterValue = "all"
  }) {
    const count =
      typeof unreadCount === "number"
        ? unreadCount
        : (notifications || []).filter((n) => !n.is_read).length;

    const sideBadge = document.getElementById("sidebarNotifBadge");
    if (sideBadge) {
      sideBadge.textContent = String(count);
      sideBadge.classList.toggle("is-zero", count === 0);
    }

    const topBadge = document.getElementById("topbarNotifBadge");
    if (topBadge) {
      topBadge.textContent = String(count);
      topBadge.classList.toggle("is-hidden", count === 0);
    }

    const renderNotifItems = (items) =>
      items
        .map(
          (n) => `
          <div class="notif-item ${n.is_read ? "" : "unread"}">
            <div class="notif-content">
              <span class="notif-dot" aria-hidden="true"></span>
              <div>
                <div class="notif-title">${escapeHtml(n.title)}</div>
                <p class="notif-message">${escapeHtml(n.message)}</p>
                <span class="notif-time">${escapeHtml(
                  window.SahaayaNotifications.formatTimestamp(n.created_at)
                )}</span>
              </div>
            </div>
            ${
              !n.is_read
                ? `<button type="button" class="btn btn-outline-navy btn-sm btn-mark-read" data-notif-id="${escapeHtml(
                    n.id
                  )}">Mark read</button>`
                : ""
            }
          </div>
        `
        )
        .join("");

    if (ovNotifsEl) {
      if (!notifications || notifications.length === 0) {
        ovNotifsEl.innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
              </svg>
            </div>
            <h3>No Notifications Yet</h3>
            <p>Booking confirmations and status updates will appear here.</p>
          </div>
        `;
      } else {
        ovNotifsEl.innerHTML = `<div class="notifications-list">${renderNotifItems(
          notifications.slice(0, 4)
        )}</div>`;
      }
    }

    if (fullNotifsEl) {
      const visible =
        filterValue === "unread"
          ? (notifications || []).filter((n) => !n.is_read)
          : notifications || [];
      if (visible.length === 0) {
        fullNotifsEl.innerHTML = `
          <div class="empty-state">
            <h3>${filterValue === "unread" ? "No Unread Notifications" : "Notification Inbox Empty"}</h3>
            <p>Alerts from bookings and account activity appear here automatically.</p>
          </div>
        `;
      } else {
        fullNotifsEl.innerHTML = `<div class="notifications-list">${renderNotifItems(
          visible
        )}</div>`;
      }
    }
  }

  function wireNotificationHandlers({
    isAuthorized,
    ovNotifsEl,
    fullNotifsEl,
    markOvBtnId,
    markAllBtnId,
    clearBtnId,
    onRefresh
  }) {
    const filterEl = document.getElementById("notifFilterSelect");
    if (filterEl) {
      filterEl.addEventListener("change", onRefresh);
    }

    [ovNotifsEl, fullNotifsEl].forEach((container) => {
      if (!container) return;
      container.addEventListener("click", async (event) => {
        const btn = event.target.closest(".btn-mark-read");
        if (!btn || !isAuthorized()) return;
        const notifId = btn.dataset.notifId;
        if (!notifId) return;
        try {
          await window.SahaayaNotifications.markAsRead(notifId);
          await onRefresh();
        } catch (err) {
          showToast(err.message || "Unable to update notification.");
        }
      });
    });

    async function handleMarkAllRead() {
      if (!isAuthorized()) return;
      try {
        await window.SahaayaNotifications.markAllRead();
        await onRefresh();
        showToast("All notifications marked as read.");
      } catch (err) {
        showToast(err.message || "Unable to mark notifications read.");
      }
    }

    const ovBtn = document.getElementById(markOvBtnId);
    const fullMarkBtn = document.getElementById(markAllBtnId);
    if (ovBtn) ovBtn.addEventListener("click", handleMarkAllRead);
    if (fullMarkBtn) fullMarkBtn.addEventListener("click", handleMarkAllRead);

    const clearBtn = document.getElementById(clearBtnId);
    if (clearBtn) {
      clearBtn.addEventListener("click", async () => {
        if (!isAuthorized()) return;
        try {
          await window.SahaayaNotifications.clearAll();
          await onRefresh();
          showToast("Notifications cleared.");
        } catch (err) {
          showToast(err.message || "Unable to clear notifications.");
        }
      });
    }
  }

  function bindModalCloseHandlers(modalEl, closeFn) {
    if (!modalEl) return;
    modalEl.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", closeFn);
    });
    modalEl.addEventListener("click", (event) => {
      if (event.target === modalEl) closeFn();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && modalEl.classList.contains("open")) {
        closeFn();
      }
    });
  }

  /* ========================================================================
     2. CUSTOMER DASHBOARD INITIALIZATION
     ======================================================================== */
  async function initCustomerDashboard() {
    const VIEW_META = {
      overview: {
        title: "Customer Dashboard",
        subtitle: "Manage your bookings, browse verified assistants, and track confirmations."
      },
      "book-assistant": {
        title: "Book a Personal Assistant",
        subtitle: "Submit a new assistance request with a unique Booking ID."
      },
      assistants: {
        title: "Available Assistants",
        subtitle: "Search registered personal assistants by location or service category."
      },
      "my-bookings": {
        title: "My Active Bookings",
        subtitle: "Track pending requests and access direct contact details after acceptance."
      },
      "booking-history": {
        title: "Booking History",
        subtitle: "Completed, cancelled, and declined assistance requests."
      },
      notifications: {
        title: "Notifications",
        subtitle: "Real-time updates on assistant responses and booking confirmations."
      },
      reports: {
        title: "Booking Reports",
        subtitle: "Summary metrics, category distribution, CSV & PDF reports."
      },
      profile: {
        title: "My Profile",
        subtitle: "Update your contact phone number and default service location."
      },
      settings: {
        title: "Account Settings",
        subtitle: "Customize notifications and default booking preferences."
      }
    };

    await syncSessionIfMissing("customer");
    const shell = setupSharedShell(VIEW_META, "customer", "Customer Guest", "Customer");
    const state = {
      assistants: [],
      bookings: [],
      notifications: [],
      unreadCount: 0,
      profile: null
    };

    setMinBookingDates(["bookDate", "modalBookDate"]);

    const quickBookBtn = document.getElementById("quickBookBtn");
    if (quickBookBtn) {
      quickBookBtn.addEventListener("click", () => shell.switchView("book-assistant"));
    }

    const overviewSearch = document.getElementById("overviewAssistantSearch");
    const overviewFilter = document.getElementById("overviewServiceFilter");
    const catalogSearch = document.getElementById("assistantSearchInput");
    const catalogFilter = document.getElementById("assistantServiceFilter");

    function buildAssistantCardHtml(assistant) {
      const services = Array.isArray(assistant.services) ? assistant.services : [];
      const availability = Array.isArray(assistant.availability) ? assistant.availability : [];
      const safeName = escapeHtml(assistant.full_name);
      const safeLocation = escapeHtml(assistant.location || "Location not specified");
      const safeExp = escapeHtml(assistant.experience || "Verified Assistant");
      const primaryService = services[0] || "Daily Errands & Shopping";
      const badgeHtml =
        assistant.approval_status === "Approved"
          ? `<span class="status-badge status-approved" style="margin-bottom:0.55rem;">Verified Assistant</span>`
          : `<span class="status-badge status-pending" style="margin-bottom:0.55rem;">Pending Review</span>`;

      return `
        <article class="assistant-card">
          <div class="assistant-card-head">
            <div class="assistant-avatar">${escapeHtml(getInitials(assistant.full_name))}</div>
            <div>
              <h3 class="assistant-name">${safeName}</h3>
              <p class="assistant-meta">${safeLocation} &bull; ${safeExp}</p>
            </div>
          </div>
          <div>${badgeHtml}</div>
          <div class="assistant-tags">
            ${services.map((srv) => `<span class="service-pill">${escapeHtml(srv)}</span>`).join("")}
          </div>
          <p class="assistant-availability">
            <strong>Availability:</strong> ${
              availability.length > 0 ? escapeHtml(availability.join(", ")) : "Flexible"
            }
          </p>
          <button
            type="button"
            class="btn btn-primary btn-book-assistant"
            data-assistant-id="${escapeHtml(assistant.id)}"
            data-assistant-name="${safeName}"
            data-primary-service="${escapeHtml(primaryService)}"
          >
            Book Now
          </button>
        </article>
      `;
    }

    function renderAssistantsGrid(containerEl, query, serviceCategory) {
      if (!containerEl) return 0;
      const q = (query || "").trim().toLowerCase();
      const filtered = state.assistants.filter((assistant) => {
        const services = Array.isArray(assistant.services) ? assistant.services : [];
        if (serviceCategory && !services.includes(serviceCategory)) return false;
        if (!q) return true;
        return [assistant.full_name, assistant.location, assistant.experience, ...services]
          .join(" ")
          .toLowerCase()
          .includes(q);
      });

      if (state.assistants.length === 0) {
        containerEl.className = "";
        containerEl.innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                <circle cx="9" cy="7" r="4"></circle>
                <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
              </svg>
            </div>
            <h3>No Personal Assistants Available Yet</h3>
            <p>
              The directory starts empty with zero fake records. Registered personal assistants appear here
              once registered and approved, or you can submit an open booking request.
            </p>
            <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:0.65rem;">
              <button type="button" class="btn btn-primary btn-sm" id="emptyStateBookBtn">
                Book Now (General Request)
              </button>
              <a href="register.html?role=assistant" class="btn btn-outline-navy btn-sm">
                Register an Assistant
              </a>
            </div>
          </div>
        `;
        const emptyBtn = containerEl.querySelector("#emptyStateBookBtn");
        if (emptyBtn) {
          emptyBtn.addEventListener("click", () => shell.switchView("book-assistant"));
        }
        return 0;
      }

      if (filtered.length === 0) {
        containerEl.className = "";
        containerEl.innerHTML = `
          <div class="empty-state">
            <h3>No Matching Assistants Found</h3>
            <p>Try clearing your search term or selecting "All Services".</p>
          </div>
        `;
        return 0;
      }

      containerEl.className = "assistants-grid";
      containerEl.innerHTML = filtered.map(buildAssistantCardHtml).join("");
      return filtered.length;
    }

    function refreshAssistantViews() {
      renderAssistantsGrid(
        document.getElementById("overviewAssistantsGrid"),
        overviewSearch ? overviewSearch.value : "",
        overviewFilter ? overviewFilter.value : ""
      );

      const catCount = renderAssistantsGrid(
        document.getElementById("assistantCatalogGrid"),
        catalogSearch ? catalogSearch.value : "",
        catalogFilter ? catalogFilter.value : ""
      );

      const countLabel = document.getElementById("assistantResultCount");
      if (countLabel) {
        countLabel.textContent =
          state.assistants.length === 0
            ? "0 available assistants"
            : `Showing ${catCount} of ${state.assistants.length} assistant(s)`;
      }

      const bookAssistantSelect = document.getElementById("bookAssistantSelect");
      if (bookAssistantSelect) {
        const prevVal = bookAssistantSelect.value;
        bookAssistantSelect.innerHTML = `<option value="">Next Available Verified Assistant</option>`;
        state.assistants.forEach((a) => {
          const opt = document.createElement("option");
          opt.value = a.id;
          opt.textContent = `${a.full_name} — ${a.location || "Available"}`;
          bookAssistantSelect.appendChild(opt);
        });
        if (prevVal && state.assistants.some((a) => String(a.id) === prevVal)) {
          bookAssistantSelect.value = prevVal;
        }
      }
    }

    [overviewSearch, overviewFilter, catalogSearch, catalogFilter].forEach((ctrl) => {
      if (ctrl) {
        ctrl.addEventListener("input", refreshAssistantViews);
        ctrl.addEventListener("change", refreshAssistantViews);
      }
    });

    function renderStatsAndReports() {
      const counts = {
        total: state.bookings.length,
        pending: 0,
        accepted: 0,
        completed: 0,
        cancelled: 0,
        rejected: 0
      };
      state.bookings.forEach((b) => {
        const st = String(b.status || "").toLowerCase();
        if (st in counts) counts[st] += 1;
      });

      const kpiMap = {
        statTotalBookings: counts.total,
        statPendingBookings: counts.pending,
        statConfirmedBookings: counts.accepted + counts.completed,
        statCompletedBookings: counts.completed,
        reportTotalCount: counts.total,
        reportPendingCount: counts.pending,
        reportConfirmedCount: counts.accepted,
        reportCompletedCount: counts.completed,
        reportCancelledCount: counts.cancelled + counts.rejected
      };

      Object.entries(kpiMap).forEach(([id, value]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(value);
      });

      renderServiceBreakdownChart(
        document.getElementById("reportServiceBreakdown"),
        state.bookings
      );
    }

    function buildBookingItemHtml(booking, allowCancel) {
      const canCancel = allowCancel && booking.status === "Pending";
      const isAccepted = booking.status === "Accepted" || booking.status === "Completed";
      const contactBtn = isAccepted
        ? `<button type="button" class="btn btn-primary btn-sm btn-view-contact" data-booking-id="${escapeHtml(
            booking.booking_id
          )}">Contact Assistant</button>`
        : "";
      const cancelBtn = canCancel
        ? `<button type="button" class="btn btn-danger-outline btn-sm btn-cancel-booking" data-booking-id="${escapeHtml(
            booking.booking_id
          )}">Cancel Request</button>`
        : "";

      const privacyFooter = isAccepted
        ? `<div class="privacy-unlocked"><strong>Booking Confirmed:</strong> ${escapeHtml(
            booking.assistant_name
          )} &bull; Phone: ${escapeHtml(booking.assistant_phone || "Not provided")}</div>`
        : booking.status === "Pending"
          ? `<div class="privacy-locked">Assistant phone number stays private until your booking is accepted.</div>`
          : "";

      return `
        <div class="booking-item">
          <div class="booking-main">
            <div class="booking-service">
              ${escapeHtml(booking.service_category)} &bull;
              <span class="request-id-pill">${escapeHtml(booking.booking_id)}</span>
            </div>
            <div class="booking-details">
              <strong>Assistant:</strong> ${escapeHtml(booking.assistant_name)} &bull;
              <strong>Date:</strong> ${escapeHtml(booking.booking_date)} &bull;
              <strong>Time:</strong> ${escapeHtml(booking.booking_time)} &bull;
              <strong>Location:</strong> ${escapeHtml(booking.location)}
            </div>
            ${privacyFooter}
          </div>
          <div class="booking-actions">
            ${buildStatusPillHtml(booking.status)}
            ${contactBtn}
            ${cancelBtn}
          </div>
        </div>
      `;
    }

    function renderBookingLists() {
      const ovAcceptedEl = document.getElementById("ovAcceptedConfirmation");
      const acceptedList = state.bookings.filter((b) => b.status === "Accepted");
      if (ovAcceptedEl) {
        if (acceptedList.length > 0) {
          ovAcceptedEl.classList.remove("is-hidden");
          ovAcceptedEl.innerHTML = window.SahaayaBookings.renderBookingConfirmationHtml(
            acceptedList[0]
          );
        } else {
          ovAcceptedEl.classList.add("is-hidden");
          ovAcceptedEl.innerHTML = "";
        }
      }

      const activeBookings = state.bookings.filter(
        (b) => b.status === "Pending" || b.status === "Accepted"
      );
      const historyFilterEl = document.getElementById("historyStatusFilter");
      const historyFilter = historyFilterEl ? historyFilterEl.value : "";
      const historyBookings = state.bookings.filter((b) =>
        ["Completed", "Cancelled", "Rejected"].includes(b.status)
      );
      const filteredHistory =
        historyFilter && historyFilter !== "all"
          ? historyBookings.filter((b) => b.status === historyFilter)
          : historyBookings;

      const ovBookingsEl = document.getElementById("overviewBookingsList");
      if (ovBookingsEl) {
        if (state.bookings.length === 0) {
          ovBookingsEl.innerHTML = `
            <div class="empty-state">
              <h3>No Bookings Submitted Yet</h3>
              <p>Your recent assistance requests and confirmations will appear here.</p>
              <button type="button" class="btn btn-primary btn-sm" data-go-view="book-assistant">
                Book an Assistant
              </button>
            </div>
          `;
          const btn = ovBookingsEl.querySelector("[data-go-view]");
          if (btn) btn.addEventListener("click", () => shell.switchView("book-assistant"));
        } else {
          ovBookingsEl.innerHTML = `<div class="bookings-list">${state.bookings
            .slice(0, 4)
            .map((b) => buildBookingItemHtml(b, true))
            .join("")}</div>`;
        }
      }

      const myBookingsEl = document.getElementById("myBookingsList");
      if (myBookingsEl) {
        if (activeBookings.length === 0) {
          myBookingsEl.innerHTML = `
            <div class="empty-state">
              <h3>No Active Bookings</h3>
              <p>You have no pending or accepted bookings right now.</p>
              <button type="button" class="btn btn-primary btn-sm" id="myBookingsEmptyCta">
                Create New Booking
              </button>
            </div>
          `;
          const btn = myBookingsEl.querySelector("#myBookingsEmptyCta");
          if (btn) btn.addEventListener("click", () => shell.switchView("book-assistant"));
        } else {
          myBookingsEl.innerHTML = `<div class="bookings-list">${activeBookings
            .map((b) => buildBookingItemHtml(b, true))
            .join("")}</div>`;
        }
      }

      const historyEl = document.getElementById("bookingHistoryList");
      if (historyEl) {
        if (filteredHistory.length === 0) {
          historyEl.innerHTML = `
            <div class="empty-state">
              <h3>No Booking History Yet</h3>
              <p>Completed, cancelled, or rejected bookings will be archived here.</p>
            </div>
          `;
        } else {
          historyEl.innerHTML = `<div class="bookings-list">${filteredHistory
            .map((b) => buildBookingItemHtml(b, false))
            .join("")}</div>`;
        }
      }
    }

    const historyStatusFilter = document.getElementById("historyStatusFilter");
    if (historyStatusFilter) {
      historyStatusFilter.addEventListener("change", renderBookingLists);
    }

    // Quick-book & confirmation modals
    const quickBookModal = document.getElementById("quickBookingModal");
    const modalBookingForm = document.getElementById("modalBookingForm");
    const modalAssistantId = document.getElementById("modalAssistantId");
    const modalBookService = document.getElementById("modalBookService");
    const modalAssistantSummary = document.getElementById("modalAssistantSummary");
    const confModal = document.getElementById("bookingConfirmationModal");
    const confBody = document.getElementById("bookingConfirmationBody");

    function closeQuickBookModal() {
      if (quickBookModal) quickBookModal.classList.remove("open");
    }

    function openQuickBookModal(assistantId, assistantName, primaryService) {
      if (modalAssistantId) modalAssistantId.value = assistantId || "";
      if (modalAssistantSummary) {
        modalAssistantSummary.textContent = assistantName
          ? `Requesting Personal Assistant: ${assistantName}`
          : "Confirm task details to submit your booking request.";
      }
      if (modalBookService && primaryService) modalBookService.value = primaryService;
      if (state.profile && state.profile.location) {
        const modalLoc = document.getElementById("modalBookLocation");
        if (modalLoc && !modalLoc.value) modalLoc.value = state.profile.location;
      }
      setMinBookingDates(["modalBookDate"]);
      if (quickBookModal) quickBookModal.classList.add("open");
    }

    function openConfirmationModal(booking) {
      if (!confModal || !confBody) return;
      confBody.innerHTML = window.SahaayaBookings.renderBookingConfirmationHtml(booking);
      confModal.classList.add("open");
    }

    bindModalCloseHandlers(quickBookModal, closeQuickBookModal);
    bindModalCloseHandlers(confModal, () => {
      if (confModal) confModal.classList.remove("open");
    });

    document.addEventListener("click", async (event) => {
      const bookBtn = event.target.closest(".btn-book-assistant");
      if (bookBtn) {
        openQuickBookModal(
          bookBtn.dataset.assistantId,
          bookBtn.dataset.assistantName,
          bookBtn.dataset.primaryService
        );
        return;
      }

      const contactBtn = event.target.closest(".btn-view-contact");
      if (contactBtn) {
        const match = state.bookings.find((b) => b.booking_id === contactBtn.dataset.bookingId);
        if (match) openConfirmationModal(match);
        return;
      }

      const cancelBtn = event.target.closest(".btn-cancel-booking");
      if (cancelBtn) {
        if (!shell.isAuthorized) {
          showToast("Please sign in as a Customer to manage bookings.");
          return;
        }
        const bookingId = cancelBtn.dataset.bookingId;
        cancelBtn.disabled = true;
        try {
          await window.SahaayaBookings.cancelBooking(bookingId);
          await loadCustomerData();
          showToast(`Booking ${bookingId} cancelled.`);
        } catch (err) {
          showToast(err.message || "Unable to cancel booking.");
          cancelBtn.disabled = false;
        }
      }
    });

    // Main booking form
    const customerBookingForm = document.getElementById("customerBookingForm");
    if (customerBookingForm) {
      customerBookingForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const feedback = customerBookingForm.querySelector(".form-feedback");
        if (!shell.isAuthorized) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = "Sign in with your Customer account before submitting a booking.";
          }
          return;
        }

        const service = document.getElementById("bookService").value;
        const assistantId = document.getElementById("bookAssistantSelect").value || null;
        const date = document.getElementById("bookDate").value;
        const timeSlot = document.getElementById("bookTime").value;
        const duration = document.getElementById("bookDuration").value;
        const location = document.getElementById("bookLocation").value.trim();
        const notes = document.getElementById("bookNotes").value.trim();

        if (!service || !date || !timeSlot || location.length < 2 || notes.length < 5) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent =
              "Please complete all required fields (requirements at least 5 characters).";
          }
          return;
        }

        const timeErr = isValidPastTimeError(date, timeSlot);
        if (timeErr) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = timeErr;
          }
          return;
        }

        const submitBtn = customerBookingForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        try {
          const created = await window.SahaayaBookings.createBooking({
            assistantId,
            service,
            date,
            timeSlot,
            duration,
            location,
            notes
          });
          if (feedback) {
            feedback.className = "form-feedback show success";
            feedback.textContent = `Booking ${created.booking_id} created for ${service} on ${date}. Status: Pending.`;
          }
          customerBookingForm.reset();
          setMinBookingDates(["bookDate"]);
          if (state.profile && state.profile.location) {
            document.getElementById("bookLocation").value = state.profile.location;
          }
          await loadCustomerData();
          showToast(`Booking ${created.booking_id} submitted!`);
        } catch (err) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = err.message || "Unable to create booking.";
          }
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    if (modalBookingForm) {
      modalBookingForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const feedback = modalBookingForm.querySelector(".form-feedback");
        if (!shell.isAuthorized) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = "Sign in as a Customer to submit a booking request.";
          }
          return;
        }

        const assistantId = modalAssistantId ? modalAssistantId.value || null : null;
        const service = modalBookService ? modalBookService.value : "";
        const date = document.getElementById("modalBookDate").value;
        const timeSlot = document.getElementById("modalBookTime").value;
        const duration = document.getElementById("modalBookDuration").value;
        const location = document.getElementById("modalBookLocation").value.trim();
        const notes = document.getElementById("modalBookNotes").value.trim();

        if (!service || !date || !timeSlot || location.length < 2 || notes.length < 5) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent =
              "Complete date, time, location, and requirements (at least 5 characters).";
          }
          return;
        }

        const timeErr = isValidPastTimeError(date, timeSlot);
        if (timeErr) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = timeErr;
          }
          return;
        }

        const submitBtn = modalBookingForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        try {
          const created = await window.SahaayaBookings.createBooking({
            assistantId,
            service,
            date,
            timeSlot,
            duration,
            location,
            notes
          });
          modalBookingForm.reset();
          if (feedback) feedback.className = "form-feedback";
          closeQuickBookModal();
          await loadCustomerData();
          showToast(`Booking ${created.booking_id} submitted as Pending.`);
        } catch (err) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = err.message || "Unable to submit booking.";
          }
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    // Profile & settings forms
    const profileForm = document.getElementById("profileForm");
    const profAuthNotice = document.getElementById("profAuthNotice");
    if (profAuthNotice) {
      profAuthNotice.classList.toggle("is-hidden", shell.isAuthorized);
    }

    function populateCustomerProfileForms(profile) {
      if (!profile) return;
      const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val || "";
      };
      setVal("profName", profile.full_name);
      setVal("profEmail", profile.email);
      setVal("profPhone", profile.phone);
      setVal("profLocation", profile.location);

      const bookLoc = document.getElementById("bookLocation");
      if (bookLoc && !bookLoc.value && profile.location) bookLoc.value = profile.location;
      const modalLoc = document.getElementById("modalBookLocation");
      if (modalLoc && !modalLoc.value && profile.location) modalLoc.value = profile.location;

      const prefBookingNotifs = document.getElementById("prefBookingNotifs");
      const prefReminderNotifs = document.getElementById("prefReminderNotifs");
      const prefDefaultService = document.getElementById("prefDefaultService");
      if (prefBookingNotifs) prefBookingNotifs.checked = profile.booking_notifications !== false;
      if (prefReminderNotifs) prefReminderNotifs.checked = profile.reminder_notifications !== false;
      if (prefDefaultService && profile.preferred_service) {
        prefDefaultService.value = profile.preferred_service;
      }
      const bookService = document.getElementById("bookService");
      if (bookService && profile.preferred_service) {
        bookService.value = profile.preferred_service;
      }
    }

    if (profileForm) {
      profileForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const feedback = profileForm.querySelector(".form-feedback");
        if (!shell.isAuthorized) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = "Please sign in as a Customer to save profile updates.";
          }
          return;
        }

        const fullName = document.getElementById("profName").value.trim();
        const phone = document.getElementById("profPhone").value.trim();
        const location = document.getElementById("profLocation").value.trim();

        if (fullName.length < 2 || !isValidPhone(phone) || location.length < 2) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = "Enter a valid full name, 10-digit phone number, and location.";
          }
          return;
        }

        try {
          const updated = await window.SahaayaAPI.request("/api/accounts/profile/", {
            method: "PATCH",
            body: JSON.stringify({ full_name: fullName, phone, location })
          });
          state.profile = updated;
          window.SahaayaAPI.updateSessionUser({
            fullName: updated.full_name,
            phone: updated.phone,
            location: updated.location
          });
          if (shell.topbarUserName) shell.topbarUserName.textContent = updated.full_name;
          if (shell.topbarUserAvatar) shell.topbarUserAvatar.textContent = getInitials(updated.full_name);
          if (feedback) {
            feedback.className = "form-feedback show success";
            feedback.textContent = "Profile changes saved to database.";
          }
          showToast("Customer profile updated.");
        } catch (err) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = err.message || "Unable to update profile.";
          }
        }
      });
    }

    const settingsForm = document.getElementById("settingsForm");
    if (settingsForm) {
      settingsForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!shell.isAuthorized) {
          showToast("Sign in as a Customer to save account settings.");
          return;
        }
        try {
          const updated = await window.SahaayaAPI.request("/api/accounts/profile/", {
            method: "PATCH",
            body: JSON.stringify({
              booking_notifications: Boolean(
                document.getElementById("prefBookingNotifs").checked
              ),
              reminder_notifications: Boolean(
                document.getElementById("prefReminderNotifs").checked
              ),
              preferred_service: document.getElementById("prefDefaultService").value
            })
          });
          state.profile = updated;
          populateCustomerProfileForms(updated);
          showToast("Preferences saved.");
        } catch (err) {
          showToast(err.message || "Unable to save preferences.");
        }
      });
    }

    const clearLocalDataBtn = document.getElementById("clearLocalDataBtn");
    if (clearLocalDataBtn) {
      clearLocalDataBtn.addEventListener("click", async () => {
        if (!shell.isAuthorized) {
          showToast("No signed-in notification inbox to clear.");
          return;
        }
        try {
          await window.SahaayaNotifications.clearAll();
          await refreshCustomerNotifications();
          showToast("Notification history cleared. Database bookings remain protected.");
        } catch (err) {
          showToast(err.message || "Unable to clear notifications.");
        }
      });
    }

    // Export & Print controls
    const exportCsvBtn = document.getElementById("exportReportBtn");
    if (exportCsvBtn) {
      exportCsvBtn.addEventListener("click", () => {
        exportBookingsCsv(state.bookings, "sahaaya-customer-bookings-report.csv");
      });
    }

    const exportPdfBtn = document.getElementById("exportPdfBtn");
    if (exportPdfBtn) {
      exportPdfBtn.addEventListener("click", () => {
        if (!shell.isAuthorized) {
          showToast("Sign in as a Customer to download PDF reports.");
          return;
        }
        triggerPdfDownload("/api/reports/customer/pdf/", "sahaaya-customer-report.pdf", exportPdfBtn);
      });
    }

    const printReportBtn = document.getElementById("printReportBtn");
    if (printReportBtn) {
      printReportBtn.addEventListener("click", () => window.print());
    }

    async function refreshCustomerNotifications() {
      if (!shell.isAuthorized) {
        renderNotificationWidgets({
          notifications: [],
          unreadCount: 0,
          ovNotifsEl: document.getElementById("overviewNotificationsList"),
          fullNotifsEl: document.getElementById("fullNotificationsList")
        });
        return;
      }
      const data = await window.SahaayaNotifications.fetchNotifications(false);
      state.notifications = data.notifications || [];
      state.unreadCount = data.unread_count || 0;
      const filterEl = document.getElementById("notifFilterSelect");
      renderNotificationWidgets({
        notifications: state.notifications,
        unreadCount: state.unreadCount,
        ovNotifsEl: document.getElementById("overviewNotificationsList"),
        fullNotifsEl: document.getElementById("fullNotificationsList"),
        filterValue: filterEl ? filterEl.value : "all"
      });
    }

    wireNotificationHandlers({
      isAuthorized: () => shell.isAuthorized,
      ovNotifsEl: document.getElementById("overviewNotificationsList"),
      fullNotifsEl: document.getElementById("fullNotificationsList"),
      markOvBtnId: "overviewMarkAllReadBtn",
      markAllBtnId: "markAllNotifsReadBtn",
      clearBtnId: "clearNotifsBtn",
      onRefresh: refreshCustomerNotifications
    });

    async function loadCustomerData() {
      try {
        state.assistants = await window.SahaayaBookings.fetchAvailableAssistants();
      } catch (err) {
        state.assistants = [];
        showToast(err.message || "Unable to load assistants directory.");
      }

      if (shell.isAuthorized) {
        try {
          const [bookings, profile, notifData] = await Promise.all([
            window.SahaayaBookings.fetchBookings(),
            window.SahaayaAPI.request("/api/accounts/profile/"),
            window.SahaayaNotifications.fetchNotifications(false)
          ]);
          state.bookings = Array.isArray(bookings) ? bookings : [];
          state.profile = profile;
          state.notifications = notifData.notifications || [];
          state.unreadCount = notifData.unread_count || 0;
          populateCustomerProfileForms(profile);
        } catch (err) {
          showToast(err.message || "Unable to load customer records.");
        }
      }

      refreshAssistantViews();
      renderStatsAndReports();
      renderBookingLists();
      const filterEl = document.getElementById("notifFilterSelect");
      renderNotificationWidgets({
        notifications: state.notifications,
        unreadCount: state.unreadCount,
        ovNotifsEl: document.getElementById("overviewNotificationsList"),
        fullNotifsEl: document.getElementById("fullNotificationsList"),
        filterValue: filterEl ? filterEl.value : "all"
      });
    }

    await loadCustomerData();
  }

  /* ========================================================================
     3. PERSONAL ASSISTANT DASHBOARD INITIALIZATION
     ======================================================================== */
  async function initAssistantDashboard() {
    const VIEW_META = {
      overview: {
        title: "Personal Assistant Dashboard",
        subtitle: "Track incoming booking requests, active assignments, and availability."
      },
      profile: {
        title: "My Profile",
        subtitle: "Update your contact details, phone number, experience, and services offered."
      },
      availability: {
        title: "Manage Availability",
        subtitle: "Control your active booking status and weekly time windows."
      },
      "booking-requests": {
        title: "Incoming Booking Requests",
        subtitle: "Accept or reject requests; customer contact unlocks only after acceptance."
      },
      "accepted-bookings": {
        title: "Accepted Bookings",
        subtitle: "Authorized assignments with full customer contact details."
      },
      "completed-bookings": {
        title: "Completed Bookings",
        subtitle: "Archive of finished personal assistance assignments."
      },
      notifications: {
        title: "Notifications",
        subtitle: "Real-time booking alerts and request status changes."
      },
      reports: {
        title: "Assistant Reports",
        subtitle: "Request breakdown, completion summary, CSV & PDF reports."
      },
      settings: {
        title: "Assistant Settings",
        subtitle: "Configure booking matching and notification preferences."
      }
    };

    await syncSessionIfMissing("assistant");
    const shell = setupSharedShell(VIEW_META, "assistant", "Assistant Guest", "Personal Assistant");
    const state = {
      profile: null,
      bookings: [],
      notifications: [],
      unreadCount: 0
    };

    const astProfAuthNotice = document.getElementById("astProfAuthNotice");
    if (astProfAuthNotice) {
      astProfAuthNotice.classList.toggle("is-hidden", shell.isAuthorized);
    }

    function populateAssistantProfileForms(profile) {
      if (!profile) return;
      const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val || "";
      };
      setVal("astProfName", profile.full_name);
      setVal("astProfEmail", profile.email);
      setVal("astProfPhone", profile.phone);
      setVal("astProfLocation", profile.location);
      setVal("astProfExperience", profile.experience);
      setVal("astAvailNote", profile.availability_note);

      const services = new Set(Array.isArray(profile.services) ? profile.services : []);
      document.querySelectorAll('input[name="astServices"]').forEach((cb) => {
        cb.checked = services.has(cb.value);
      });

      const availability = new Set(Array.isArray(profile.availability) ? profile.availability : []);
      document.querySelectorAll('input[name="astAvailability"]').forEach((cb) => {
        cb.checked = availability.has(cb.value);
      });

      const acceptingToggle = document.getElementById("astAcceptingToggle");
      if (acceptingToggle) acceptingToggle.checked = profile.is_accepting_bookings !== false;

      const prefNotifs = document.getElementById("astPrefBookingNotifs");
      const prefFilter = document.getElementById("astPrefFilterServices");
      if (prefNotifs) prefNotifs.checked = profile.booking_notifications !== false;
      if (prefFilter) prefFilter.checked = Boolean(profile.filter_by_offered_services);

      const statusTextEl = document.getElementById("astAvailStatusText");
      const statusPillEl = document.getElementById("astAvailStatusPill");
      if (statusTextEl && statusPillEl) {
        if (profile.approval_status === "Pending") {
          statusPillEl.textContent = "Pending Approval";
          statusPillEl.className = "availability-pill is-offline";
          statusTextEl.textContent = "Your application is awaiting administrator approval.";
        } else if (profile.is_accepting_bookings !== false) {
          statusPillEl.textContent = "Accepting Bookings";
          statusPillEl.className = "availability-pill";
          statusTextEl.textContent = `Accepting bookings (${
            availability.size > 0 ? Array.from(availability).join(", ") : "Flexible"
          })`;
        } else {
          statusPillEl.textContent = "Paused";
          statusPillEl.className = "availability-pill is-offline";
          statusTextEl.textContent = "Hidden from new customer searches until availability resumes.";
        }
      }
    }

    function buildRequestCardHtml(booking) {
      return `
        <article class="request-card">
          <div class="request-card-top">
            <div>
              <span class="request-id-pill">${escapeHtml(booking.booking_id)}</span>
              <div class="request-customer-name">${escapeHtml(booking.customer_name)}</div>
              <div class="request-service-label">${escapeHtml(booking.service_category)}</div>
            </div>
            ${buildStatusPillHtml(booking.status)}
          </div>
          <div class="request-meta-grid">
            <div class="request-meta-item">
              <span>Date</span>
              <strong>${escapeHtml(booking.booking_date)}</strong>
            </div>
            <div class="request-meta-item">
              <span>Time</span>
              <strong>${escapeHtml(booking.booking_time)}</strong>
            </div>
            <div class="request-meta-item">
              <span>Duration</span>
              <strong>${escapeHtml(booking.duration || "2 Hours")}</strong>
            </div>
            <div class="request-meta-item">
              <span>Contact Access</span>
              <strong>After Acceptance</strong>
            </div>
          </div>
          <div class="request-requirements">
            <strong>Requirements</strong>
            ${escapeHtml(booking.additional_requirements || "No extra notes.")}
          </div>
          <div class="privacy-locked" style="margin-bottom:0.85rem;">
            Customer phone, email, and address unlock only after you accept this booking.
          </div>
          <div class="request-actions">
            <button type="button" class="btn btn-primary btn-sm btn-accept-req" data-booking-id="${escapeHtml(
              booking.booking_id
            )}">Accept Request</button>
            <button type="button" class="btn btn-danger-outline btn-sm btn-reject-req" data-booking-id="${escapeHtml(
              booking.booking_id
            )}">Reject Request</button>
          </div>
        </article>
      `;
    }

    function buildAssignedItemHtml(booking) {
      const completeBtn =
        booking.status === "Accepted"
          ? `<button type="button" class="btn btn-primary btn-sm btn-complete-booking" data-booking-id="${escapeHtml(
              booking.booking_id
            )}">Mark Completed</button>`
          : "";

      return `
        <div class="booking-item">
          <div class="booking-main">
            <div class="booking-service">
              ${escapeHtml(booking.service_category)} &mdash; ${escapeHtml(booking.customer_name)}
            </div>
            <div class="booking-details">
              <strong>Booking ID:</strong> ${escapeHtml(booking.booking_id)} &bull;
              <strong>Date:</strong> ${escapeHtml(booking.booking_date)} &bull;
              <strong>Time:</strong> ${escapeHtml(booking.booking_time)} &bull;
              <strong>Duration:</strong> ${escapeHtml(booking.duration || "2 Hours")}
            </div>
          </div>
          <div class="booking-actions">
            ${buildStatusPillHtml(booking.status)}
            <button
              type="button"
              class="btn btn-outline-navy btn-sm btn-view-customer"
              data-booking-id="${escapeHtml(booking.booking_id)}"
            >
              View Customer Details
            </button>
            ${completeBtn}
          </div>
        </div>
      `;
    }

    function renderAssistantViews() {
      const pendingRequests = state.bookings.filter((b) => b.status === "Pending");
      const acceptedBookings = state.bookings.filter((b) => b.status === "Accepted");
      const completedBookings = state.bookings.filter((b) => b.status === "Completed");
      const rejectedBookings = state.bookings.filter((b) => b.status === "Rejected");
      const totalCombined = state.bookings.length;

      const statMap = {
        astStatPending: pendingRequests.length,
        astStatAccepted: acceptedBookings.length,
        astStatCompleted: completedBookings.length,
        astStatTotal: totalCombined,
        astReportTotal: totalCombined,
        astReportPending: pendingRequests.length,
        astReportAccepted: acceptedBookings.length,
        astReportCompleted: completedBookings.length,
        astReportRejected: rejectedBookings.length
      };
      Object.entries(statMap).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
      });

      const reqBadge = document.getElementById("sidebarReqBadge");
      if (reqBadge) {
        reqBadge.textContent = String(pendingRequests.length);
        reqBadge.classList.toggle("is-zero", pendingRequests.length === 0);
      }

      const ovRequestsEl = document.getElementById("overviewRequestsGrid");
      const fullRequestsEl = document.getElementById("bookingRequestsGrid");
      [
        { el: ovRequestsEl, items: pendingRequests.slice(0, 4) },
        { el: fullRequestsEl, items: pendingRequests }
      ].forEach(({ el, items }) => {
        if (!el) return;
        if (items.length === 0) {
          el.className = "";
          el.innerHTML = `
            <div class="empty-state">
              <h3>No Incoming Booking Requests</h3>
              <p>Pending requests from customers will appear here for review.</p>
            </div>
          `;
        } else {
          el.className = "requests-grid";
          el.innerHTML = items.map(buildRequestCardHtml).join("");
        }
      });

      const acceptedEl = document.getElementById("acceptedBookingsList");
      if (acceptedEl) {
        acceptedEl.innerHTML =
          acceptedBookings.length === 0
            ? `<div class="empty-state"><h3>No Accepted Bookings Yet</h3><p>Accept an incoming request to unlock customer details and start coordination.</p></div>`
            : `<div class="bookings-list">${acceptedBookings.map(buildAssignedItemHtml).join("")}</div>`;
      }

      const completedEl = document.getElementById("completedBookingsList");
      if (completedEl) {
        completedEl.innerHTML =
          completedBookings.length === 0
            ? `<div class="empty-state"><h3>No Completed Bookings Yet</h3><p>Bookings you mark as completed will appear here.</p></div>`
            : `<div class="bookings-list">${completedBookings.map(buildAssignedItemHtml).join("")}</div>`;
      }

      renderServiceBreakdownChart(
        document.getElementById("astReportBreakdown"),
        state.bookings
      );
    }

    // Customer details modal
    const customerDetailsModal = document.getElementById("customerDetailsModal");
    const customerDetailsBody = document.getElementById("customerDetailsBody");
    bindModalCloseHandlers(customerDetailsModal, () => {
      if (customerDetailsModal) customerDetailsModal.classList.remove("open");
    });

    async function openCustomerDetailsModal(bookingId) {
      if (!customerDetailsModal || !customerDetailsBody) return;
      try {
        const details = await window.SahaayaBookings.fetchAuthorizedCustomerDetails(bookingId);
        customerDetailsBody.innerHTML = `
          <div class="customer-details-grid">
            <div class="detail-row">
              <span class="detail-label">Booking ID</span>
              <span class="detail-value">${escapeHtml(details.booking_id)}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Status</span>
              <span class="detail-value">${buildStatusPillHtml(details.status)}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Customer Name</span>
              <span class="detail-value">${escapeHtml(details.customer_name)}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Customer Email</span>
              <span class="detail-value">${escapeHtml(details.customer_email)}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Customer Phone</span>
              <span class="detail-value">${escapeHtml(details.customer_phone)}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Service Location</span>
              <span class="detail-value">${escapeHtml(details.location)}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Service &amp; Schedule</span>
              <span class="detail-value">${escapeHtml(details.service_category)} &bull; ${escapeHtml(
          details.booking_date
        )} (${escapeHtml(details.booking_time)})</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Requirements</span>
              <span class="detail-value">${escapeHtml(details.additional_requirements || "—")}</span>
            </div>
          </div>
        `;
        customerDetailsModal.classList.add("open");
      } catch (err) {
        showToast(err.message || "Customer details are restricted until acceptance.");
      }
    }

    // Request actions delegation
    document.addEventListener("click", async (event) => {
      const acceptBtn = event.target.closest(".btn-accept-req");
      const rejectBtn = event.target.closest(".btn-reject-req");
      const completeBtn = event.target.closest(".btn-complete-booking");
      const viewCustBtn = event.target.closest(".btn-view-customer");

      if (viewCustBtn) {
        await openCustomerDetailsModal(viewCustBtn.dataset.bookingId);
        return;
      }

      if (!shell.isAuthorized && (acceptBtn || rejectBtn || completeBtn)) {
        showToast("Sign in as a Personal Assistant to act on bookings.");
        return;
      }

      if (acceptBtn) {
        const id = acceptBtn.dataset.bookingId;
        acceptBtn.disabled = true;
        try {
          await window.SahaayaBookings.acceptBooking(id);
          await loadAssistantData();
          showToast(`Booking ${id} accepted! Customer notified and details authorized.`);
        } catch (err) {
          showToast(err.message || "Unable to accept booking.");
          acceptBtn.disabled = false;
        }
      } else if (rejectBtn) {
        const id = rejectBtn.dataset.bookingId;
        rejectBtn.disabled = true;
        try {
          await window.SahaayaBookings.rejectBooking(id);
          await loadAssistantData();
          showToast(`Booking ${id} rejected.`);
        } catch (err) {
          showToast(err.message || "Unable to reject booking.");
          rejectBtn.disabled = false;
        }
      } else if (completeBtn) {
        const id = completeBtn.dataset.bookingId;
        completeBtn.disabled = true;
        try {
          await window.SahaayaBookings.completeBooking(id);
          await loadAssistantData();
          showToast(`Booking ${id} marked completed.`);
        } catch (err) {
          showToast(err.message || "Unable to complete booking.");
          completeBtn.disabled = false;
        }
      }
    });

    // Profile form
    const astProfileForm = document.getElementById("astProfileForm");
    if (astProfileForm) {
      astProfileForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const feedback = astProfileForm.querySelector(".form-feedback");
        if (!shell.isAuthorized) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = "Sign in as a Personal Assistant to save profile changes.";
          }
          return;
        }

        const fullName = document.getElementById("astProfName").value.trim();
        const phone = document.getElementById("astProfPhone").value.trim();
        const location = document.getElementById("astProfLocation").value.trim();
        const experience = document.getElementById("astProfExperience").value;
        const services = Array.from(
          document.querySelectorAll('input[name="astServices"]:checked')
        ).map((el) => el.value);

        if (fullName.length < 2 || !isValidPhone(phone) || location.length < 2 || !experience || services.length === 0) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent =
              "Provide full name, valid phone number, location, experience level, and at least one service.";
          }
          return;
        }

        try {
          const updated = await window.SahaayaAPI.request("/api/assistants/me/", {
            method: "PATCH",
            body: JSON.stringify({
              full_name: fullName,
              phone,
              location,
              experience,
              services
            })
          });
          state.profile = updated;
          window.SahaayaAPI.updateSessionUser({
            fullName: updated.full_name,
            phone: updated.phone,
            location: updated.location
          });
          if (shell.topbarUserName) shell.topbarUserName.textContent = updated.full_name;
          if (shell.topbarUserAvatar) shell.topbarUserAvatar.textContent = getInitials(updated.full_name);
          if (feedback) {
            feedback.className = "form-feedback show success";
            feedback.textContent = "Assistant profile updated in database.";
          }
          showToast("Assistant profile saved.");
        } catch (err) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = err.message || "Unable to update profile.";
          }
        }
      });
    }

    // Availability form
    const astAvailabilityForm = document.getElementById("astAvailabilityForm");
    if (astAvailabilityForm) {
      astAvailabilityForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const feedback = astAvailabilityForm.querySelector(".form-feedback");
        if (!shell.isAuthorized) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = "Sign in as a Personal Assistant to update availability.";
          }
          return;
        }

        const isAccepting = Boolean(document.getElementById("astAcceptingToggle").checked);
        const availability = Array.from(
          document.querySelectorAll('input[name="astAvailability"]:checked')
        ).map((el) => el.value);
        const availNote = document.getElementById("astAvailNote").value.trim();

        if (isAccepting && availability.length === 0) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = "Select at least one availability window while accepting bookings.";
          }
          return;
        }

        try {
          const updated = await window.SahaayaAPI.request("/api/assistants/me/", {
            method: "PATCH",
            body: JSON.stringify({
              is_accepting_bookings: isAccepting,
              availability,
              availability_note: availNote
            })
          });
          state.profile = updated;
          populateAssistantProfileForms(updated);
          if (feedback) {
            feedback.className = "form-feedback show success";
            feedback.textContent = "Availability settings saved.";
          }
          showToast("Availability updated.");
        } catch (err) {
          if (feedback) {
            feedback.className = "form-feedback show error";
            feedback.textContent = err.message || "Unable to update availability.";
          }
        }
      });
    }

    // Assistant preferences
    const astSettingsForm = document.getElementById("astSettingsForm");
    if (astSettingsForm) {
      astSettingsForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!shell.isAuthorized) {
          showToast("Sign in as a Personal Assistant to save settings.");
          return;
        }
        try {
          const updated = await window.SahaayaAPI.request("/api/assistants/me/", {
            method: "PATCH",
            body: JSON.stringify({
              booking_notifications: Boolean(
                document.getElementById("astPrefBookingNotifs").checked
              ),
              filter_by_offered_services: Boolean(
                document.getElementById("astPrefFilterServices").checked
              )
            })
          });
          state.profile = updated;
          await loadAssistantData();
          showToast("Assistant preferences saved.");
        } catch (err) {
          showToast(err.message || "Unable to save assistant settings.");
        }
      });
    }

    // Reports export & PDF
    const astExportBtn = document.getElementById("astExportReportBtn");
    if (astExportBtn) {
      astExportBtn.addEventListener("click", () => {
        exportBookingsCsv(state.bookings, "sahaaya-assistant-report.csv");
      });
    }
    const astExportPdfBtn = document.getElementById("astExportPdfBtn");
    if (astExportPdfBtn) {
      astExportPdfBtn.addEventListener("click", () => {
        if (!shell.isAuthorized) {
          showToast("Sign in as a Personal Assistant to download PDF reports.");
          return;
        }
        triggerPdfDownload("/api/reports/assistant/pdf/", "sahaaya-assistant-report.pdf", astExportPdfBtn);
      });
    }
    const astPrintBtn = document.getElementById("astPrintReportBtn");
    if (astPrintBtn) astPrintBtn.addEventListener("click", () => window.print());

    async function refreshAssistantNotifications() {
      if (!shell.isAuthorized) {
        renderNotificationWidgets({
          notifications: [],
          unreadCount: 0,
          ovNotifsEl: document.getElementById("astOverviewNotifsList"),
          fullNotifsEl: document.getElementById("astFullNotifsList")
        });
        return;
      }
      const data = await window.SahaayaNotifications.fetchNotifications(false);
      state.notifications = data.notifications || [];
      state.unreadCount = data.unread_count || 0;
      const filterEl = document.getElementById("notifFilterSelect");
      renderNotificationWidgets({
        notifications: state.notifications,
        unreadCount: state.unreadCount,
        ovNotifsEl: document.getElementById("astOverviewNotifsList"),
        fullNotifsEl: document.getElementById("astFullNotifsList"),
        filterValue: filterEl ? filterEl.value : "all"
      });
    }

    wireNotificationHandlers({
      isAuthorized: () => shell.isAuthorized,
      ovNotifsEl: document.getElementById("astOverviewNotifsList"),
      fullNotifsEl: document.getElementById("astFullNotifsList"),
      markOvBtnId: "astOvMarkAllReadBtn",
      markAllBtnId: "astMarkAllNotifsReadBtn",
      clearBtnId: "astClearNotifsBtn",
      onRefresh: refreshAssistantNotifications
    });

    async function loadAssistantData() {
      if (shell.isAuthorized) {
        try {
          const [profile, bookings, notifData] = await Promise.all([
            window.SahaayaAPI.request("/api/assistants/me/"),
            window.SahaayaBookings.fetchBookings(),
            window.SahaayaNotifications.fetchNotifications(false)
          ]);
          state.profile = profile;
          state.bookings = Array.isArray(bookings) ? bookings : [];
          state.notifications = notifData.notifications || [];
          state.unreadCount = notifData.unread_count || 0;
          populateAssistantProfileForms(profile);
        } catch (err) {
          showToast(err.message || "Unable to load assistant dashboard data.");
        }
      } else {
        const statusTextEl = document.getElementById("astAvailStatusText");
        const statusPillEl = document.getElementById("astAvailStatusPill");
        if (statusPillEl) {
          statusPillEl.textContent = "Guest Preview";
          statusPillEl.className = "availability-pill is-offline";
        }
        if (statusTextEl) {
          statusTextEl.textContent =
            "Sign in as a Personal Assistant to view and manage your booking availability.";
        }
      }
      renderAssistantViews();
      const filterEl = document.getElementById("notifFilterSelect");
      renderNotificationWidgets({
        notifications: state.notifications,
        unreadCount: state.unreadCount,
        ovNotifsEl: document.getElementById("astOverviewNotifsList"),
        fullNotifsEl: document.getElementById("astFullNotifsList"),
        filterValue: filterEl ? filterEl.value : "all"
      });
    }

    await loadAssistantData();
  }

  /* ========================================================================
     4. ADMIN DASHBOARD INITIALIZATION
     ======================================================================== */
  async function initAdminDashboard() {
    const VIEW_META = {
      overview: {
        title: "Admin Platform Overview",
        subtitle: "Live metrics across registered customers, assistants, bookings, and feedback."
      },
      customers: {
        title: "Manage Customers",
        subtitle: "Search, filter, inspect, and moderate registered customer accounts."
      },
      assistants: {
        title: "Manage Assistants",
        subtitle: "View assistant profiles, services, experience, and approval statuses."
      },
      "approve-assistants": {
        title: "Approve Assistants",
        subtitle: "Verify or reject Personal Assistant registrations before listing."
      },
      bookings: {
        title: "Manage Bookings",
        subtitle: "Monitor and update platform-wide personal assistant bookings."
      },
      reports: {
        title: "Platform Reports",
        subtitle: "Generate and download CSV or PDF analytics for bookings and users."
      },
      feedback: {
        title: "Feedback & Contact Inquiries",
        subtitle: "Review and resolve contact messages sent through the homepage."
      },
      notifications: {
        title: "Admin Notifications",
        subtitle: "Alerts for registrations, bookings, approvals, and feedback."
      },
      activity: {
        title: "Activity Audit Log",
        subtitle: "Chronological record of administrative and platform events."
      },
      settings: {
        title: "Platform Governance Settings",
        subtitle: "Configure approval gating, audit logging, and admin notifications."
      }
    };

    await syncSessionIfMissing("admin");
    const shell = setupSharedShell(VIEW_META, "admin", "Administrator", "Admin");
    const accessGate = document.getElementById("adminAccessGate");
    const gateMsg = document.getElementById("adminAccessGateMsg");
    const wrongRoleLink = document.getElementById("adminWrongRoleLink");
    const workspace = document.getElementById("adminWorkspace");

    if (!shell.isAuthorized) {
      if (accessGate) accessGate.classList.remove("is-hidden");
      if (workspace) workspace.classList.add("is-hidden");
      if (gateMsg) {
        gateMsg.textContent =
          shell.session && shell.session.role
            ? `Signed in as "${shell.session.role}". Administrator access is required to manage users, approvals, and reports.`
            : "This workspace requires an authenticated Administrator account created via Django.";
      }
      if (wrongRoleLink && shell.session && shell.session.role) {
        wrongRoleLink.classList.remove("is-hidden");
        wrongRoleLink.href =
          shell.session.role === "assistant"
            ? "assistant-dashboard.html"
            : "customer-dashboard.html";
      }
      document.querySelectorAll(".sidebar-link[data-view], [data-go-view]").forEach((btn) => {
        btn.addEventListener("click", () => {
          showToast("Sign in as an Administrator to access Admin tabs.");
          if (accessGate) accessGate.scrollIntoView({ behavior: "smooth", block: "center" });
        });
      });
      return;
    }

    if (accessGate) accessGate.classList.add("is-hidden");
    if (workspace) workspace.classList.remove("is-hidden");

    const state = {
      customers: [],
      assistants: [],
      bookings: [],
      feedbacks: [],
      activities: [],
      notifications: [],
      unreadCount: 0,
      settings: null
    };

    const adminDetailModal = document.getElementById("adminDetailModal");
    const adminDetailTitle = document.getElementById("adminDetailTitle");
    const adminDetailBody = document.getElementById("adminDetailBody");
    bindModalCloseHandlers(adminDetailModal, () => {
      if (adminDetailModal) adminDetailModal.classList.remove("open");
    });

    function openDetailModal(title, rows) {
      if (!adminDetailModal || !adminDetailBody) return;
      if (adminDetailTitle) adminDetailTitle.textContent = title;
      adminDetailBody.innerHTML = `
        <div class="customer-details-grid">
          ${rows
            .map(
              ([label, val]) => `
            <div class="detail-row">
              <span class="detail-label">${escapeHtml(label)}</span>
              <span class="detail-value">${escapeHtml(val || "—")}</span>
            </div>
          `
            )
            .join("")}
        </div>
      `;
      adminDetailModal.classList.add("open");
    }

    function renderOverviewAndReports() {
      const pendingAst = state.assistants.filter((a) => a.approval_status === "Pending");
      const approvedAst = state.assistants.filter((a) => a.approval_status === "Approved");
      const pendingBk = state.bookings.filter((b) => b.status === "Pending");
      const confirmedBk = state.bookings.filter((b) => b.status === "Accepted");
      const completedBk = state.bookings.filter((b) => b.status === "Completed");

      const statMap = {
        admStatCustomers: state.customers.length,
        admStatAssistants: state.assistants.length,
        admStatBookings: state.bookings.length,
        admStatPending: pendingBk.length,
        admStatConfirmed: confirmedBk.length,
        admStatCompleted: completedBk.length,
        admRepCustomers: state.customers.length,
        admRepAssistants: state.assistants.length,
        admRepApproved: approvedAst.length,
        admRepBookings: state.bookings.length,
        admRepCompleted: completedBk.length
      };
      Object.entries(statMap).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
      });

      const pendingBadge = document.getElementById("sidebarPendingAstBadge");
      if (pendingBadge) {
        pendingBadge.textContent = String(pendingAst.length);
        pendingBadge.classList.toggle("is-zero", pendingAst.length === 0);
      }

      const ovApprovals = document.getElementById("admOvApprovalsList");
      if (ovApprovals) {
        if (pendingAst.length === 0) {
          ovApprovals.innerHTML = `<div class="empty-state"><h3>No Pending Approvals</h3><p>All registered personal assistants have been reviewed.</p></div>`;
        } else {
          ovApprovals.innerHTML = `<div class="bookings-list">${pendingAst
            .slice(0, 4)
            .map(
              (a) => `
              <div class="booking-item">
                <div class="booking-main">
                  <div class="booking-service">${escapeHtml(a.full_name)}</div>
                  <div class="booking-details">${escapeHtml(a.location)} &bull; ${escapeHtml(
                (a.services || []).join(", ")
              )}</div>
                </div>
                <div class="booking-actions">
                  <button type="button" class="btn btn-primary btn-sm btn-adm-approve" data-user-id="${escapeHtml(
                    a.id
                  )}">Approve</button>
                  <button type="button" class="btn btn-danger-outline btn-sm btn-adm-reject" data-user-id="${escapeHtml(
                    a.id
                  )}">Reject</button>
                </div>
              </div>
            `
            )
            .join("")}</div>`;
        }
      }

      renderServiceBreakdownChart(
        document.getElementById("admReportServiceBreakdown"),
        state.bookings
      );
    }

    function renderCustomersTable() {
      const container = document.getElementById("admCustomersTableContainer");
      const locFilter = document.getElementById("admCustomerLocFilter");
      const q = (document.getElementById("admCustomerSearch")?.value || "").trim().toLowerCase();
      const selectedLoc = locFilter ? locFilter.value : "";

      if (locFilter) {
        const locations = Array.from(
          new Set(state.customers.map((c) => c.location).filter(Boolean))
        ).sort();
        const prev = locFilter.value;
        locFilter.innerHTML = `<option value="">All Locations</option>`;
        locations.forEach((loc) => {
          const opt = document.createElement("option");
          opt.value = loc;
          opt.textContent = loc;
          locFilter.appendChild(opt);
        });
        if (locations.includes(prev)) locFilter.value = prev;
      }

      const filtered = state.customers.filter((c) => {
        if (selectedLoc && c.location !== selectedLoc) return false;
        if (!q) return true;
        return [c.full_name, c.email, c.phone, c.location].join(" ").toLowerCase().includes(q);
      });

      if (!container) return;
      if (filtered.length === 0) {
        container.innerHTML = `<div class="empty-state"><h3>No Customers Found</h3><p>Registered customer accounts will appear here.</p></div>`;
        return;
      }

      container.innerHTML = `
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Phone</th>
                <th>Location</th>
                <th>Bookings</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (c) => `
                <tr>
                  <td>
                    <div class="table-primary">${escapeHtml(c.full_name)}</div>
                    <div class="table-sub">${escapeHtml(c.email)}</div>
                  </td>
                  <td>${escapeHtml(c.phone || "—")}</td>
                  <td>${escapeHtml(c.location || "—")}</td>
                  <td>${escapeHtml(c.booking_count ?? 0)}</td>
                  <td>
                    <div class="table-actions">
                      <button type="button" class="btn btn-outline-navy btn-sm btn-view-cust-rec" data-user-id="${escapeHtml(
                        c.id
                      )}">View</button>
                      <button type="button" class="btn btn-danger-outline btn-sm btn-del-cust-rec" data-user-id="${escapeHtml(
                        c.id
                      )}">Remove</button>
                    </div>
                  </td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;
    }

    function renderAssistantsAndApprovals() {
      const tableEl = document.getElementById("admAssistantsTableContainer");
      const q = (document.getElementById("admAssistantSearch")?.value || "").trim().toLowerCase();
      const statusFilter = document.getElementById("admAssistantApprovalFilter")?.value || "";
      const srvFilter = document.getElementById("admAssistantServiceFilter")?.value || "";

      const filtered = state.assistants.filter((a) => {
        if (statusFilter && a.approval_status !== statusFilter) return false;
        if (srvFilter && !(a.services || []).includes(srvFilter)) return false;
        if (!q) return true;
        return [a.full_name, a.email, a.location, ...(a.services || [])]
          .join(" ")
          .toLowerCase()
          .includes(q);
      });

      if (tableEl) {
        if (filtered.length === 0) {
          tableEl.innerHTML = `<div class="empty-state"><h3>No Assistants Found</h3><p>Registered personal assistants appear here automatically.</p></div>`;
        } else {
          tableEl.innerHTML = `
            <div class="data-table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Assistant</th>
                    <th>Services</th>
                    <th>Location &amp; Exp</th>
                    <th>Approval</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
                    .map(
                      (a) => `
                    <tr>
                      <td>
                        <div class="table-primary">${escapeHtml(a.full_name)}</div>
                        <div class="table-sub">${escapeHtml(a.email)} &bull; ${escapeHtml(
                        a.phone || "—"
                      )}</div>
                      </td>
                      <td>${escapeHtml((a.services || []).join(", "))}</td>
                      <td>${escapeHtml(a.location)} &bull; ${escapeHtml(a.experience || "—")}</td>
                      <td>${buildStatusPillHtml(a.approval_status)}</td>
                      <td>
                        <div class="table-actions">
                          <button type="button" class="btn btn-outline-navy btn-sm btn-view-ast-rec" data-user-id="${escapeHtml(
                            a.id
                          )}">View</button>
                          ${
                            a.approval_status !== "Approved"
                              ? `<button type="button" class="btn btn-primary btn-sm btn-adm-approve" data-user-id="${escapeHtml(
                                  a.id
                                )}">Approve</button>`
                              : ""
                          }
                          ${
                            a.approval_status !== "Rejected"
                              ? `<button type="button" class="btn btn-danger-outline btn-sm btn-adm-reject" data-user-id="${escapeHtml(
                                  a.id
                                )}">Reject</button>`
                              : ""
                          }
                        </div>
                      </td>
                    </tr>
                  `
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          `;
        }
      }

      // Approval queue cards
      const queueEl = document.getElementById("admApproveGrid");
      const approveQ = (document.getElementById("admApproveSearch")?.value || "").trim().toLowerCase();
      const pendingList = state.assistants.filter((a) => {
        if (a.approval_status !== "Pending") return false;
        if (!approveQ) return true;
        return [a.full_name, a.email, a.location, ...(a.services || [])]
          .join(" ")
          .toLowerCase()
          .includes(approveQ);
      });

      if (queueEl) {
        if (pendingList.length === 0) {
          queueEl.className = "";
          queueEl.innerHTML = `<div class="empty-state"><h3>Approval Queue Clear</h3><p>No pending Personal Assistant registrations await review.</p></div>`;
        } else {
          queueEl.className = "requests-grid";
          queueEl.innerHTML = pendingList
            .map(
              (a) => `
              <article class="request-card">
                <div class="request-card-top">
                  <div>
                    <span class="request-id-pill">AST-${escapeHtml(a.id)}</span>
                    <div class="request-customer-name">${escapeHtml(a.full_name)}</div>
                    <div class="request-service-label">${escapeHtml((a.services || []).join(", ") || "Personal Assistance")}</div>
                  </div>
                  ${buildStatusPillHtml(a.approval_status)}
                </div>
                <div class="request-meta-grid">
                  <div class="request-meta-item">
                    <span>Email</span>
                    <strong>${escapeHtml(a.email)}</strong>
                  </div>
                  <div class="request-meta-item">
                    <span>Phone</span>
                    <strong>${escapeHtml(a.phone || "—")}</strong>
                  </div>
                  <div class="request-meta-item">
                    <span>Location</span>
                    <strong>${escapeHtml(a.location)}</strong>
                  </div>
                  <div class="request-meta-item">
                    <span>Experience</span>
                    <strong>${escapeHtml(a.experience || "—")}</strong>
                  </div>
                </div>
                <div class="request-actions">
                  <button type="button" class="btn btn-primary btn-sm btn-adm-approve" data-user-id="${escapeHtml(
                    a.id
                  )}">Approve Assistant</button>
                  <button type="button" class="btn btn-danger-outline btn-sm btn-adm-reject" data-user-id="${escapeHtml(
                    a.id
                  )}">Reject</button>
                </div>
              </article>
            `
            )
            .join("");
        }
      }
    }

    function renderBookingsTable() {
      const container = document.getElementById("admBookingsTableContainer");
      const q = (document.getElementById("admBookingSearch")?.value || "").trim().toLowerCase();
      const stFilter = document.getElementById("admBookingStatusFilter")?.value || "";
      const srvFilter = document.getElementById("admBookingServiceFilter")?.value || "";

      const filtered = state.bookings.filter((b) => {
        if (stFilter && b.status !== stFilter) return false;
        if (srvFilter && b.service_category !== srvFilter) return false;
        if (!q) return true;
        return [b.booking_id, b.customer_name, b.assistant_name, b.location, b.service_category]
          .join(" ")
          .toLowerCase()
          .includes(q);
      });

      if (!container) return;
      if (filtered.length === 0) {
        container.innerHTML = `<div class="empty-state"><h3>No Bookings Found</h3><p>Submitted bookings appear here for administrative oversight.</p></div>`;
        return;
      }

      container.innerHTML = `
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Booking ID</th>
                <th>Customer</th>
                <th>Service &amp; Assistant</th>
                <th>Schedule</th>
                <th>Status</th>
                <th>Update Status</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (b) => `
                <tr>
                  <td>
                    <div class="table-primary">${escapeHtml(b.booking_id)}</div>
                    <div class="table-sub">${escapeHtml(b.location)}</div>
                  </td>
                  <td>
                    <div class="table-primary">${escapeHtml(b.customer_name)}</div>
                    <div class="table-sub">${escapeHtml(b.customer_email)}</div>
                  </td>
                  <td>
                    <div class="table-primary">${escapeHtml(b.service_category)}</div>
                    <div class="table-sub">${escapeHtml(b.assistant_name)}</div>
                  </td>
                  <td>${escapeHtml(b.booking_date)} (${escapeHtml(b.booking_time)})</td>
                  <td>${buildStatusPillHtml(b.status)}</td>
                  <td>
                    <div class="table-actions">
                      <select class="filter-select adm-bk-status-select" data-booking-id="${escapeHtml(
                        b.booking_id
                      )}" aria-label="Status for ${escapeHtml(b.booking_id)}">
                        ${["Pending", "Accepted", "Completed", "Rejected", "Cancelled"]
                          .map(
                            (st) =>
                              `<option value="${st}" ${
                                b.status === st ? "selected" : ""
                              }>${st}</option>`
                          )
                          .join("")}
                      </select>
                      <button type="button" class="btn btn-outline-navy btn-sm btn-view-bk-rec" data-booking-id="${escapeHtml(
                        b.booking_id
                      )}">View</button>
                    </div>
                  </td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;
    }

    function renderFeedbackTable() {
      const container = document.getElementById("admFeedbackTableContainer");
      const q = (document.getElementById("admFeedbackSearch")?.value || "").trim().toLowerCase();
      const stFilter = document.getElementById("admFeedbackStatusFilter")?.value || "";

      const filtered = state.feedbacks.filter((f) => {
        if (stFilter && f.status !== stFilter) return false;
        if (!q) return true;
        return [f.feedback_id, f.sender_name, f.sender_email, f.topic, f.message]
          .join(" ")
          .toLowerCase()
          .includes(q);
      });

      if (!container) return;
      if (filtered.length === 0) {
        container.innerHTML = `<div class="empty-state"><h3>No Feedback Inquiries</h3><p>Contact messages submitted via the homepage appear here.</p></div>`;
        return;
      }

      container.innerHTML = `
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Sender</th>
                <th>Topic &amp; Message</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map(
                  (f) => `
                <tr>
                  <td>
                    <div class="table-primary">${escapeHtml(f.sender_name)}</div>
                    <div class="table-sub">${escapeHtml(f.sender_email)}</div>
                  </td>
                  <td>
                    <div class="table-primary">${escapeHtml(f.topic)}</div>
                    <div class="table-sub">${escapeHtml(f.message)}</div>
                  </td>
                  <td>${buildStatusPillHtml(f.status)}</td>
                  <td>
                    <div class="table-actions">
                      <select class="filter-select adm-fb-status-select" data-feedback-id="${escapeHtml(
                        f.feedback_id
                      )}" aria-label="Feedback status">
                        ${["Open", "Reviewed", "Resolved"]
                          .map(
                            (st) =>
                              `<option value="${st}" ${
                                f.status === st ? "selected" : ""
                              }>${st}</option>`
                          )
                          .join("")}
                      </select>
                      <button type="button" class="btn btn-danger-outline btn-sm btn-del-fb" data-feedback-id="${escapeHtml(
                        f.feedback_id
                      )}">Delete</button>
                    </div>
                  </td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;
    }

    function renderActivityList() {
      const container = document.getElementById("admActivityList");
      const q = (document.getElementById("admActivitySearch")?.value || "").trim().toLowerCase();
      const catFilter = document.getElementById("admActivityCategoryFilter")?.value || "";

      const filtered = state.activities.filter((a) => {
        if (catFilter && a.category !== catFilter) return false;
        if (!q) return true;
        return [a.actor, a.action, a.details, a.category].join(" ").toLowerCase().includes(q);
      });

      if (!container) return;
      if (filtered.length === 0) {
        container.innerHTML = `<div class="empty-state"><h3>No Activity Logged Yet</h3><p>Platform audit events appear here automatically.</p></div>`;
        return;
      }

      container.innerHTML = `
        <div class="activity-list">
          ${filtered
            .map(
              (a) => `
            <div class="activity-item">
              <div class="activity-main">
                <span class="activity-badge">${escapeHtml(a.category)}</span>
                <div>
                  <div class="activity-action">${escapeHtml(a.action)}</div>
                  <div class="activity-details">${escapeHtml(a.actor)} &mdash; ${escapeHtml(
                a.details || "—"
              )}</div>
                </div>
              </div>
              <span class="activity-time">${escapeHtml(
                window.SahaayaNotifications.formatTimestamp(a.created_at)
              )}</span>
            </div>
          `
            )
            .join("")}
        </div>
      `;
    }

    // Wire search/filter listeners
    [
      { ids: ["admCustomerSearch", "admCustomerLocFilter"], fn: renderCustomersTable },
      {
        ids: [
          "admAssistantSearch",
          "admAssistantApprovalFilter",
          "admAssistantServiceFilter",
          "admApproveSearch"
        ],
        fn: renderAssistantsAndApprovals
      },
      {
        ids: ["admBookingSearch", "admBookingStatusFilter", "admBookingServiceFilter"],
        fn: renderBookingsTable
      },
      { ids: ["admFeedbackSearch", "admFeedbackStatusFilter"], fn: renderFeedbackTable },
      { ids: ["admActivitySearch", "admActivityCategoryFilter"], fn: renderActivityList }
    ].forEach(({ ids, fn }) => {
      ids.forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener("input", fn);
          el.addEventListener("change", fn);
        }
      });
    });

    // Delegate admin actions
    document.addEventListener("click", async (event) => {
      const approveBtn = event.target.closest(".btn-adm-approve");
      const rejectBtn = event.target.closest(".btn-adm-reject");
      const viewCustBtn = event.target.closest(".btn-view-cust-rec");
      const delCustBtn = event.target.closest(".btn-del-cust-rec");
      const viewAstBtn = event.target.closest(".btn-view-ast-rec");
      const viewBkBtn = event.target.closest(".btn-view-bk-rec");
      const delFbBtn = event.target.closest(".btn-del-fb");

      try {
        if (approveBtn || rejectBtn) {
          const btn = approveBtn || rejectBtn;
          const action = approveBtn ? "approve" : "reject";
          btn.disabled = true;
          await window.SahaayaAPI.request(
            `/api/assistants/admin/${encodeURIComponent(btn.dataset.userId)}/${action}/`,
            { method: "POST" }
          );
          await loadAdminData();
          showToast(`Assistant ${action === "approve" ? "approved" : "rejected"}.`);
          return;
        }

        if (viewCustBtn) {
          const cust = state.customers.find((c) => String(c.id) === viewCustBtn.dataset.userId);
          if (cust) {
            openDetailModal("Customer Account", [
              ["Full Name", cust.full_name],
              ["Email", cust.email],
              ["Phone", cust.phone],
              ["Location", cust.location],
              ["Total Bookings", String(cust.booking_count ?? 0)],
              ["Joined", window.SahaayaNotifications.formatTimestamp(cust.date_joined)]
            ]);
          }
          return;
        }

        if (delCustBtn) {
          const userId = delCustBtn.dataset.userId;
          if (!window.confirm("Remove this customer account from the database?")) return;
          await window.SahaayaAPI.request(
            `/api/accounts/admin/customers/${encodeURIComponent(userId)}/`,
            { method: "DELETE" }
          );
          await loadAdminData();
          showToast("Customer account removed.");
          return;
        }

        if (viewAstBtn) {
          const ast = state.assistants.find((a) => String(a.id) === viewAstBtn.dataset.userId);
          if (ast) {
            openDetailModal("Personal Assistant Profile", [
              ["Full Name", ast.full_name],
              ["Email", ast.email],
              ["Phone", ast.phone],
              ["Location", ast.location],
              ["Experience", ast.experience],
              ["Services", (ast.services || []).join(", ")],
              ["Availability", (ast.availability || []).join(", ")],
              ["Approval Status", ast.approval_status]
            ]);
          }
          return;
        }

        if (viewBkBtn) {
          const bk = state.bookings.find((b) => b.booking_id === viewBkBtn.dataset.bookingId);
          if (bk) {
            openDetailModal("Booking Record", [
              ["Booking ID", bk.booking_id],
              ["Status", bk.status],
              ["Customer", `${bk.customer_name} (${bk.customer_email})`],
              ["Assistant", bk.assistant_name],
              ["Service", bk.service_category],
              ["Date & Time", `${bk.booking_date} at ${bk.booking_time}`],
              ["Location", bk.location],
              ["Requirements", bk.additional_requirements]
            ]);
          }
          return;
        }

        if (delFbBtn) {
          await window.SahaayaFeedback.deleteFeedback(delFbBtn.dataset.feedbackId);
          await loadAdminData();
          showToast("Feedback inquiry deleted.");
        }
      } catch (err) {
        showToast(err.message || "Admin action failed.");
      }
    });

    document.addEventListener("change", async (event) => {
      const bkSelect = event.target.closest(".adm-bk-status-select");
      if (bkSelect) {
        const id = bkSelect.dataset.bookingId;
        try {
          await window.SahaayaBookings.updateAdminBookingStatus(id, bkSelect.value);
          await loadAdminData();
          showToast(`Booking ${id} status updated to ${bkSelect.value}.`);
        } catch (err) {
          showToast(err.message || "Unable to update booking status.");
          await loadAdminData();
        }
        return;
      }

      const fbSelect = event.target.closest(".adm-fb-status-select");
      if (fbSelect) {
        try {
          await window.SahaayaFeedback.updateFeedbackStatus(
            fbSelect.dataset.feedbackId,
            fbSelect.value
          );
          await loadAdminData();
          showToast(`Feedback marked ${fbSelect.value}.`);
        } catch (err) {
          showToast(err.message || "Unable to update feedback status.");
        }
      }
    });

    // Clear activity log, settings, and reports exports
    const clearActivityBtn = document.getElementById("admClearActivityBtn");
    if (clearActivityBtn) {
      clearActivityBtn.addEventListener("click", async () => {
        try {
          await window.SahaayaActivity.clearAdminActivity();
          await loadAdminData();
          showToast("Activity log cleared.");
        } catch (err) {
          showToast(err.message || "Unable to clear activity log.");
        }
      });
    }

    const admSettingsForm = document.getElementById("admSettingsForm");
    if (admSettingsForm) {
      admSettingsForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
          state.settings = await window.SahaayaActivity.updateAdminSettings({
            require_assistant_approval: Boolean(
              document.getElementById("admPrefRequireApproval").checked
            ),
            enable_activity_log: Boolean(document.getElementById("admPrefActivityLog").checked),
            admin_notifications: Boolean(document.getElementById("admPrefNotifications").checked)
          });
          showToast("Platform governance settings saved.");
        } catch (err) {
          showToast(err.message || "Unable to save platform settings.");
        }
      });
    }

    const resetBtn = document.getElementById("admResetPlatformDataBtn");
    if (resetBtn) {
      resetBtn.addEventListener("click", async () => {
        if (
          !window.confirm(
            "Clear admin notification inbox and activity log? User accounts and bookings remain intact in SQLite."
          )
        ) {
          return;
        }
        try {
          await Promise.all([
            window.SahaayaNotifications.clearAll(),
            window.SahaayaActivity.clearAdminActivity()
          ]);
          await loadAdminData();
          showToast("Notifications and audit logs cleared.");
        } catch (err) {
          showToast(err.message || "Unable to clear admin logs.");
        }
      });
    }

    const admExportBtn = document.getElementById("admExportReportBtn");
    const admScopeSelect = document.getElementById("admReportScopeSelect");
    if (admExportBtn) {
      admExportBtn.addEventListener("click", () => {
        const scope = admScopeSelect ? admScopeSelect.value : "bookings";
        if (scope === "bookings") {
          exportBookingsCsv(state.bookings, "sahaaya-admin-bookings-report.csv");
        } else if (scope === "customers") {
          if (state.customers.length === 0) {
            showToast("No customer records to export.");
            return;
          }
          downloadCsvRows(
            ["ID", "Name", "Email", "Phone", "Location", "Bookings"],
            state.customers.map((c) => [
              c.id,
              c.full_name,
              c.email,
              c.phone,
              c.location,
              c.booking_count ?? 0
            ]),
            "sahaaya-admin-customers-report.csv"
          );
          showToast("Customers CSV exported.");
        } else {
          if (state.assistants.length === 0) {
            showToast("No assistant records to export.");
            return;
          }
          downloadCsvRows(
            ["ID", "Name", "Email", "Phone", "Location", "Experience", "Services", "Approval"],
            state.assistants.map((a) => [
              a.id,
              a.full_name,
              a.email,
              a.phone,
              a.location,
              a.experience,
              (a.services || []).join("; "),
              a.approval_status
            ]),
            "sahaaya-admin-assistants-report.csv"
          );
          showToast("Assistants CSV exported.");
        }
      });
    }

    const admExportPdfBtn = document.getElementById("admExportPdfBtn");
    if (admExportPdfBtn) {
      admExportPdfBtn.addEventListener("click", () => {
        const scope = admScopeSelect ? admScopeSelect.value : "bookings";
        triggerPdfDownload(
          `/api/reports/admin/pdf/?scope=${encodeURIComponent(scope)}`,
          `sahaaya-admin-${scope}-report.pdf`,
          admExportPdfBtn
        );
      });
    }

    const admPrintBtn = document.getElementById("admPrintReportBtn");
    if (admPrintBtn) admPrintBtn.addEventListener("click", () => window.print());

    async function refreshAdminNotifications() {
      const data = await window.SahaayaNotifications.fetchNotifications(false);
      state.notifications = data.notifications || [];
      state.unreadCount = data.unread_count || 0;
      const filterEl = document.getElementById("notifFilterSelect");
      renderNotificationWidgets({
        notifications: state.notifications,
        unreadCount: state.unreadCount,
        ovNotifsEl: document.getElementById("admOvNotifsList"),
        fullNotifsEl: document.getElementById("admFullNotifsList"),
        filterValue: filterEl ? filterEl.value : "all"
      });
    }

    wireNotificationHandlers({
      isAuthorized: () => shell.isAuthorized,
      ovNotifsEl: document.getElementById("admOvNotifsList"),
      fullNotifsEl: document.getElementById("admFullNotifsList"),
      markOvBtnId: "admOvMarkAllReadBtn",
      markAllBtnId: "admMarkAllNotifsReadBtn",
      clearBtnId: "admClearNotifsBtn",
      onRefresh: refreshAdminNotifications
    });

    async function loadAdminData() {
      try {
        const [
          customers,
          assistants,
          bookings,
          feedbacks,
          activities,
          notifData,
          settings
        ] = await Promise.all([
          window.SahaayaAPI.request("/api/accounts/admin/customers/"),
          window.SahaayaAPI.request("/api/assistants/admin/"),
          window.SahaayaBookings.fetchBookings(),
          window.SahaayaFeedback.fetchAdminFeedback(),
          window.SahaayaActivity.fetchAdminActivity(),
          window.SahaayaNotifications.fetchNotifications(false),
          window.SahaayaActivity.fetchAdminSettings()
        ]);

        state.customers = Array.isArray(customers) ? customers : [];
        state.assistants = Array.isArray(assistants) ? assistants : [];
        state.bookings = Array.isArray(bookings) ? bookings : [];
        state.feedbacks = Array.isArray(feedbacks) ? feedbacks : [];
        state.activities = Array.isArray(activities) ? activities : [];
        state.notifications = notifData.notifications || [];
        state.unreadCount = notifData.unread_count || 0;
        state.settings = settings;

        if (settings) {
          const reqApp = document.getElementById("admPrefRequireApproval");
          const actLog = document.getElementById("admPrefActivityLog");
          const admNotif = document.getElementById("admPrefNotifications");
          if (reqApp) reqApp.checked = Boolean(settings.require_assistant_approval);
          if (actLog) actLog.checked = settings.enable_activity_log !== false;
          if (admNotif) admNotif.checked = settings.admin_notifications !== false;
        }
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          window.SahaayaAPI.clearAuthSession();
          if (gateMsg) {
            gateMsg.textContent = "Administrator authentication expired or denied. Please sign in again.";
          }
          if (accessGate) accessGate.classList.remove("is-hidden");
          if (workspace) workspace.classList.add("is-hidden");
          return;
        }
        showToast(err.message || "Unable to load admin platform data.");
      }

      renderOverviewAndReports();
      renderCustomersTable();
      renderAssistantsAndApprovals();
      renderBookingsTable();
      renderFeedbackTable();
      renderActivityList();

      const filterEl = document.getElementById("notifFilterSelect");
      renderNotificationWidgets({
        notifications: state.notifications,
        unreadCount: state.unreadCount,
        ovNotifsEl: document.getElementById("admOvNotifsList"),
        fullNotifsEl: document.getElementById("admFullNotifsList"),
        filterValue: filterEl ? filterEl.value : "all"
      });
    }

    await loadAdminData();
  }

  /* ========================================================================
     5. REPORTS CENTER INITIALIZATION (reports.html)
     ======================================================================== */
  async function initReportsPage() {
    await syncSessionIfMissing("");
    const { token, session } = getAuthContext();
    const accessGate = document.getElementById("reportsAccessGate");
    const workspace = document.getElementById("reportsWorkspace");
    const backPortalLink = document.getElementById("reportsBackPortalLink");
    const roleSubtitle = document.getElementById("reportsRoleSubtitle");
    const scopeWrap = document.getElementById("reportsScopeWrap");
    const scopeSelect = document.getElementById("repScopeSelect");
    const adminUserSummary = document.getElementById("repAdminUserSummary");

    if (!token || !session || !session.role) {
      if (accessGate) accessGate.classList.remove("is-hidden");
      if (workspace) workspace.classList.add("is-hidden");
      return;
    }

    const userRole = session.role;
    if (backPortalLink) {
      backPortalLink.href =
        userRole === "admin"
          ? "admin-dashboard.html"
          : userRole === "assistant"
            ? "assistant-dashboard.html"
            : "customer-dashboard.html";
    }

    if (accessGate) accessGate.classList.add("is-hidden");
    if (workspace) workspace.classList.remove("is-hidden");

    if (roleSubtitle) {
      roleSubtitle.textContent =
        userRole === "admin"
          ? `Administrator platform report (${session.email})`
          : userRole === "assistant"
            ? `Personal Assistant activity report for ${session.fullName}`
            : `Customer booking report for ${session.fullName}`;
    }

    let reportData = null;
    let adminCustomers = [];
    let adminAssistants = [];

    try {
      reportData = await window.SahaayaAPI.request("/api/reports/summary/");
      if (userRole === "admin") {
        const [custs, asts] = await Promise.all([
          window.SahaayaAPI.request("/api/accounts/admin/customers/"),
          window.SahaayaAPI.request("/api/assistants/admin/")
        ]);
        adminCustomers = Array.isArray(custs) ? custs : [];
        adminAssistants = Array.isArray(asts) ? asts : [];
      }
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        window.SahaayaAPI.clearAuthSession();
        if (accessGate) accessGate.classList.remove("is-hidden");
        if (workspace) workspace.classList.add("is-hidden");
        return;
      }
      showToast(err.message || "Unable to fetch report data.");
      return;
    }

    const stats = reportData.stats || {};
    const scopedBookings = Array.isArray(reportData.bookings) ? reportData.bookings : [];

    const setMetric = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(value ?? 0);
    };

    setMetric("repStatTotal", stats.total);
    setMetric("repStatPending", stats.pending);
    setMetric("repStatAccepted", stats.accepted);
    setMetric("repStatCompleted", stats.completed);
    setMetric("repStatClosed", (stats.cancelled || 0) + (stats.rejected || 0));

    if (userRole === "admin") {
      if (scopeWrap) scopeWrap.classList.remove("is-hidden");
      if (adminUserSummary) adminUserSummary.classList.remove("is-hidden");
      setMetric("repCustCount", stats.total_customers);
      setMetric("repAstCount", stats.total_assistants);
      setMetric("repAppCount", stats.approved_assistants);
      setMetric("repFbCount", stats.total_feedback);
    }

    renderServiceBreakdownChart(document.getElementById("repServiceBreakdown"), scopedBookings);

    const tableContainer = document.getElementById("repBookingsTable");
    function renderScopedReportTable() {
      if (!tableContainer) return;
      const scope = userRole === "admin" && scopeSelect ? scopeSelect.value : "bookings";

      if (scope === "customers") {
        if (adminCustomers.length === 0) {
          tableContainer.innerHTML = `<div class="empty-state"><h3>No Customers Recorded Yet</h3><p>Registered customer accounts appear here automatically.</p></div>`;
          return;
        }
        tableContainer.innerHTML = `
          <div class="data-table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Location</th>
                  <th>Bookings</th>
                </tr>
              </thead>
              <tbody>
                ${adminCustomers
                  .map(
                    (c) => `
                  <tr>
                    <td><strong class="table-primary">#${escapeHtml(c.id)}</strong></td>
                    <td>
                      <div class="table-primary">${escapeHtml(c.full_name)}</div>
                      <div class="table-sub">${escapeHtml(c.email)}</div>
                    </td>
                    <td>${escapeHtml(c.phone || "—")}</td>
                    <td>${escapeHtml(c.location || "—")}</td>
                    <td>${escapeHtml(c.booking_count ?? 0)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `;
        return;
      }

      if (scope === "assistants") {
        if (adminAssistants.length === 0) {
          tableContainer.innerHTML = `<div class="empty-state"><h3>No Assistants Recorded Yet</h3><p>Registered personal assistant profiles appear here automatically.</p></div>`;
          return;
        }
        tableContainer.innerHTML = `
          <div class="data-table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Assistant</th>
                  <th>Location &amp; Experience</th>
                  <th>Services</th>
                  <th>Approval</th>
                </tr>
              </thead>
              <tbody>
                ${adminAssistants
                  .map(
                    (a) => `
                  <tr>
                    <td>
                      <div class="table-primary">${escapeHtml(a.full_name)}</div>
                      <div class="table-sub">${escapeHtml(a.email)} &bull; ${escapeHtml(
                      a.phone || "—"
                    )}</div>
                    </td>
                    <td>${escapeHtml(a.location || "—")} &bull; ${escapeHtml(a.experience || "—")}</td>
                    <td>${escapeHtml((a.services || []).join(", ") || "—")}</td>
                    <td>${buildStatusPillHtml(a.approval_status)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `;
        return;
      }

      if (scopedBookings.length === 0) {
        tableContainer.innerHTML = `<div class="empty-state"><h3>No Bookings Recorded Yet</h3><p>Booking rows appear here automatically as assistance requests are submitted.</p></div>`;
      } else {
        tableContainer.innerHTML = `
          <div class="data-table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Booking ID</th>
                  <th>Customer</th>
                  <th>Service</th>
                  <th>Assistant</th>
                  <th>Date &amp; Time</th>
                  <th>Location</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${scopedBookings
                  .map(
                    (b) => `
                  <tr>
                    <td><strong class="table-primary">${escapeHtml(b.booking_id)}</strong></td>
                    <td>${escapeHtml(b.customer_name)}</td>
                    <td>${escapeHtml(b.service_category)}</td>
                    <td>${escapeHtml(b.assistant_name || "Open Request")}</td>
                    <td>${escapeHtml(b.booking_date)} (${escapeHtml(b.booking_time)})</td>
                    <td>${escapeHtml(b.location || "—")}</td>
                    <td>${buildStatusPillHtml(b.status)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `;
      }
    }

    renderScopedReportTable();
    if (scopeSelect) {
      scopeSelect.addEventListener("change", renderScopedReportTable);
    }

    const printBtn = document.getElementById("repPrintBtn");
    if (printBtn) printBtn.addEventListener("click", () => window.print());

    const exportPdfBtn = document.getElementById("repExportPdfBtn");
    if (exportPdfBtn) {
      exportPdfBtn.addEventListener("click", () => {
        if (userRole === "admin") {
          const scope = scopeSelect ? scopeSelect.value : "bookings";
          triggerPdfDownload(
            `/api/reports/admin/pdf/?scope=${encodeURIComponent(scope)}`,
            `sahaaya-admin-${scope}-report.pdf`,
            exportPdfBtn
          );
        } else if (userRole === "assistant") {
          triggerPdfDownload("/api/reports/assistant/pdf/", "sahaaya-assistant-report.pdf", exportPdfBtn);
        } else {
          triggerPdfDownload("/api/reports/customer/pdf/", "sahaaya-customer-report.pdf", exportPdfBtn);
        }
      });
    }

    const exportCsvBtn = document.getElementById("repExportCsvBtn");
    if (exportCsvBtn) {
      exportCsvBtn.addEventListener("click", () => {
        const scope = userRole === "admin" && scopeSelect ? scopeSelect.value : "bookings";
        if (scope === "bookings") {
          exportBookingsCsv(scopedBookings, `sahaaya-${userRole}-bookings-report.csv`);
        } else if (scope === "customers") {
          if (adminCustomers.length === 0) {
            showToast("No customer records available to export.");
            return;
          }
          downloadCsvRows(
            ["ID", "Name", "Email", "Phone", "Location", "Bookings"],
            adminCustomers.map((c) => [
              c.id,
              c.full_name,
              c.email,
              c.phone,
              c.location,
              c.booking_count ?? 0
            ]),
            "sahaaya-admin-customers-report.csv"
          );
          showToast("Customers CSV exported.");
        } else {
          if (adminAssistants.length === 0) {
            showToast("No assistant records available to export.");
            return;
          }
          downloadCsvRows(
            ["ID", "Name", "Email", "Phone", "Location", "Experience", "Services", "Approval Status"],
            adminAssistants.map((a) => [
              a.id,
              a.full_name,
              a.email,
              a.phone,
              a.location,
              a.experience,
              (a.services || []).join("; "),
              a.approval_status
            ]),
            "sahaaya-admin-assistants-report.csv"
          );
          showToast("Assistants CSV exported.");
        }
      });
    }
  }

  /* ---------- 6. Bootstrap by Page Role ---------- */
  const pageRole = document.body.dataset.dashboardRole || "customer";
  if (pageRole === "assistant") {
    initAssistantDashboard();
  } else if (pageRole === "admin") {
    initAdminDashboard();
  } else if (pageRole === "reports") {
    initReportsPage();
  } else {
    initCustomerDashboard();
  }
})();

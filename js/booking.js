/* ==========================================================================
   SAHAAYA — Personal Assistant Booking Client & Confirmation UI
   Script: js/booking.js
   Backed by Django REST APIs (/api/assistants/ and /api/bookings/).
   Assistant phone numbers are withheld by Django until status === Accepted.
   ========================================================================== */

(() => {
  "use strict";

  const SERVICE_CATEGORIES = [
    "Daily Errands & Shopping",
    "Elder & Companion Care",
    "Appointment & Travel Escort",
    "Scheduling & Admin Support",
    "Home Organization & Setup",
    "Event & Hospitality Help"
  ];

  function getTodayLocalISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function isPastDate(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || "")) return true;
    return dateStr < getTodayLocalISO();
  }

  function isPastDateTime(dateStr, timeStr) {
    if (isPastDate(dateStr)) return true;
    if (dateStr === getTodayLocalISO()) {
      const now = new Date();
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      if (/^\d{2}:\d{2}$/.test(timeStr || "")) {
        const [hh, mm] = timeStr.split(":").map(Number);
        return hh * 60 + mm <= nowMinutes;
      }
      const slotEndMinutes = {
        "Morning (8 AM – 12 PM)": 12 * 60,
        "Afternoon (12 PM – 4 PM)": 16 * 60,
        "Evening (4 PM – 8 PM)": 20 * 60
      }[timeStr || ""];
      if (slotEndMinutes !== undefined) {
        return nowMinutes >= slotEndMinutes;
      }
    }
    return false;
  }

  function formatDisplayTime(timeStr) {
    if (!/^\d{2}:\d{2}$/.test(timeStr || "")) return timeStr || "";
    const [hh, mm] = timeStr.split(":").map(Number);
    const period = hh >= 12 ? "PM" : "AM";
    const h12 = hh % 12 === 0 ? 12 : hh % 12;
    return `${h12}:${String(mm).padStart(2, "0")} ${period}`;
  }

  function escapeHtmlSafe(text) {
    if (typeof document !== "undefined" && document.createElement) {
      const div = document.createElement("div");
      div.textContent = text == null ? "" : String(text);
      return div.innerHTML;
    }
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ---------- 1. API Operations ---------- */
  async function fetchAvailableAssistants({ search = "", service = "" } = {}) {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (service) params.set("service", service);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return window.SahaayaAPI.request(`/api/assistants/${qs}`, { skipAuth: true });
  }

  async function fetchBookings({ status = "", service = "", search = "" } = {}) {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (service) params.set("service", service);
    if (search) params.set("search", search);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return window.SahaayaAPI.request(`/api/bookings/${qs}`);
  }

  async function createBooking({
    assistantId = null,
    service,
    date,
    timeSlot,
    duration = "2 Hours",
    location,
    notes
  }) {
    const payload = {
      assistant_id: assistantId ? Number(assistantId) : null,
      service_category: service,
      booking_date: date,
      booking_time: timeSlot,
      duration,
      location,
      additional_requirements: notes
    };
    return window.SahaayaAPI.request("/api/bookings/", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  }

  async function acceptBooking(bookingId) {
    return window.SahaayaAPI.request(`/api/bookings/${encodeURIComponent(bookingId)}/accept/`, {
      method: "POST"
    });
  }

  async function rejectBooking(bookingId) {
    return window.SahaayaAPI.request(`/api/bookings/${encodeURIComponent(bookingId)}/reject/`, {
      method: "POST"
    });
  }

  async function completeBooking(bookingId) {
    return window.SahaayaAPI.request(`/api/bookings/${encodeURIComponent(bookingId)}/complete/`, {
      method: "POST"
    });
  }

  async function cancelBooking(bookingId) {
    return window.SahaayaAPI.request(`/api/bookings/${encodeURIComponent(bookingId)}/cancel/`, {
      method: "POST"
    });
  }

  async function fetchAuthorizedCustomerDetails(bookingId) {
    return window.SahaayaAPI.request(
      `/api/bookings/${encodeURIComponent(bookingId)}/customer-details/`
    );
  }

  async function updateAdminBookingStatus(bookingId, status) {
    return window.SahaayaAPI.request(
      `/api/bookings/admin/${encodeURIComponent(bookingId)}/status/`,
      {
        method: "PATCH",
        body: JSON.stringify({ status })
      }
    );
  }

  /* ---------- 2. Booking Confirmation & Direct Contact Builder ---------- */
  function renderBookingConfirmationHtml(booking) {
    if (!booking || !booking.contact_links) return "";
    if (booking.status !== "Accepted" && booking.status !== "Completed") return "";

    const links = booking.contact_links;
    const actionButtons = links.has_valid_phone
      ? `
        <div class="contact-actions-row">
          <a
            href="${escapeHtmlSafe(links.whatsapp_url)}"
            target="_blank"
            rel="noopener noreferrer"
            class="btn btn-whatsapp"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>
            </svg>
            <span>Contact on WhatsApp</span>
          </a>

          <a href="${escapeHtmlSafe(links.sms_url)}" class="btn btn-sms">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
            </svg>
            <span>Send SMS</span>
          </a>

          <a href="${escapeHtmlSafe(links.tel_url)}" class="btn btn-call">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
            </svg>
            <span>Call Assistant</span>
          </a>
        </div>
      `
      : `
        <div class="privacy-locked" style="margin-bottom:0.85rem;">
          Assistant phone number was not provided on this profile.
        </div>
      `;

    return `
      <div class="confirmation-card" aria-label="Booking Confirmed">
        <div class="confirmation-header">
          <div class="confirmation-title-wrap">
            <span class="confirmation-check" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </span>
            <div>
              <h3>Booking Confirmed</h3>
              <p>Your personal assistant accepted this request. Direct contact is now unlocked.</p>
            </div>
          </div>
          <span class="status-badge status-accepted">${escapeHtmlSafe(booking.status)}</span>
        </div>

        <div class="confirmation-body">
          <div class="confirmation-grid">
            <div class="confirmation-field">
              <span>Booking ID</span>
              <strong>${escapeHtmlSafe(booking.booking_id)}</strong>
            </div>
            <div class="confirmation-field">
              <span>Service</span>
              <strong>${escapeHtmlSafe(booking.service_category)}</strong>
            </div>
            <div class="confirmation-field">
              <span>Assistant Name</span>
              <strong>${escapeHtmlSafe(booking.assistant_name)}</strong>
            </div>
            <div class="confirmation-field">
              <span>Assistant Phone Number</span>
              <strong>${escapeHtmlSafe(booking.assistant_phone || "Not provided")}</strong>
            </div>
            <div class="confirmation-field">
              <span>Date</span>
              <strong>${escapeHtmlSafe(booking.booking_date)}</strong>
            </div>
            <div class="confirmation-field">
              <span>Time</span>
              <strong>${escapeHtmlSafe(booking.booking_time)}</strong>
            </div>
          </div>

          ${actionButtons}

          <p class="contact-honesty-note">
            Selecting WhatsApp, Send SMS, or Call Assistant opens your device’s
            installed app directly with your booking details prefilled. No automated
            messages are sent by SAHAAYA.
          </p>
        </div>
      </div>
    `;
  }

  /* ---------- 3. Dedicated booking.html Page Controller ---------- */
  async function initBookingPage() {
    const bookingForm = document.getElementById("bookingPageForm");
    if (!bookingForm) return;

    let session = window.SahaayaAPI.getSession();
    let token = window.SahaayaAPI.getToken();
    if (!token || !session) {
      try {
        const synced = await window.SahaayaAPI.request("/api/accounts/session-token/", {
          skipAuth: true
        });
        if (synced && synced.authenticated && synced.token && synced.user) {
          window.SahaayaAPI.setAuthSession(synced.token, synced.user);
          token = synced.token;
          session = window.SahaayaAPI.getSession();
        }
      } catch {
        // Ignore session sync failures on guest view
      }
    }

    const customerNameInput = document.getElementById("bkCustomerName");
    const customerEmailInput = document.getElementById("bkCustomerEmail");
    const assistantSelect = document.getElementById("bkAssistant");
    const serviceSelect = document.getElementById("bkService");
    const dateInput = document.getElementById("bkDate");
    const timeInput = document.getElementById("bkTime");
    const locationInput = document.getElementById("bkLocation");
    const requirementsInput = document.getElementById("bkRequirements");
    const feedbackBanner = bookingForm.querySelector(".form-feedback");

    const trackerContainer = document.getElementById("bkStatusTrackerList");
    const statusFilterSelect = document.getElementById("bkTrackerStatusFilter");
    const previewCard = document.getElementById("bkGeneratedPreview");
    const confirmationBox = document.getElementById("bkConfirmationBox");

    let cachedBookings = [];

    function statusBadgeClass(status) {
      if (status === "Accepted") return "status-accepted";
      if (status === "Completed") return "status-completed";
      if (status === "Cancelled") return "status-cancelled";
      if (status === "Rejected") return "status-rejected";
      return "status-pending";
    }

    function setError(inputEl, errorId, msg) {
      const errEl = document.getElementById(errorId);
      if (inputEl) inputEl.classList.toggle("is-invalid", Boolean(msg));
      if (errEl) {
        errEl.textContent = msg || "";
        errEl.classList.toggle("visible", Boolean(msg));
      }
    }

    const todayISO = getTodayLocalISO();
    if (dateInput) dateInput.min = todayISO;

    if (session && session.role === "customer") {
      if (customerNameInput) {
        customerNameInput.value = session.fullName || "";
        customerNameInput.readOnly = true;
      }
      if (customerEmailInput) {
        customerEmailInput.value = session.email || "";
        customerEmailInput.readOnly = true;
      }
      if (locationInput && session.location) locationInput.value = session.location;
    } else if (feedbackBanner) {
      feedbackBanner.className = "form-feedback show error";
      feedbackBanner.innerHTML =
        'Sign in with a Customer account on <a href="login.html" style="text-decoration:underline;font-weight:700;">Login</a> to submit and track bookings.';
    }

    async function populateAssistantSelect(preselectId) {
      if (!assistantSelect) return;
      assistantSelect.innerHTML = `
        <option value="">-- Select an assistant --</option>
        <option value="any">Open Request (Assign Next Available Assistant)</option>
      `;

      try {
        const assistants = await fetchAvailableAssistants();
        assistants.forEach((a) => {
          const opt = document.createElement("option");
          opt.value = String(a.id);
          const serviceText =
            a.services && a.services.length > 0
              ? a.services.slice(0, 2).join(", ")
              : "General Support";
          opt.textContent = `${a.full_name} (${a.location || "Available"}) — ${serviceText}`;
          assistantSelect.appendChild(opt);
        });
        if (
          preselectId &&
          Array.from(assistantSelect.options).some((o) => o.value === String(preselectId))
        ) {
          assistantSelect.value = String(preselectId);
        }
      } catch {
        // Leave Open Request option usable if server offline
      }
    }

    const params = new URLSearchParams(window.location.search);
    const paramService = params.get("service");
    const paramAssistant = params.get("assistant");
    if (paramService && serviceSelect) {
      const match = Array.from(serviceSelect.options).find((o) => o.value === paramService);
      if (match) serviceSelect.value = paramService;
    }

    await populateAssistantSelect(paramAssistant);

    [
      [customerNameInput, "bkCustomerNameError"],
      [customerEmailInput, "bkCustomerEmailError"],
      [assistantSelect, "bkAssistantError"],
      [serviceSelect, "bkServiceError"],
      [dateInput, "bkDateError"],
      [timeInput, "bkTimeError"],
      [locationInput, "bkLocationError"],
      [requirementsInput, "bkRequirementsError"]
    ].forEach(([el, errId]) => {
      if (!el) return;
      const evt =
        el.tagName === "SELECT" || el.type === "date" || el.type === "time" ? "change" : "input";
      el.addEventListener(evt, () => setError(el, errId, ""));
    });

    function renderTrackerView(selectedBookingId = "") {
      if (!trackerContainer) return;
      if (!token || !session || session.role !== "customer") {
        trackerContainer.innerHTML = `
          <div class="empty-state">
            <h3>Customer Sign-In Required</h3>
            <p>Log in as a Customer to view live booking statuses and assistant contact confirmations.</p>
            <a href="login.html" class="btn btn-primary btn-sm">Sign In</a>
          </div>
        `;
        return;
      }

      const filterStatus = statusFilterSelect ? statusFilterSelect.value : "all";
      const list =
        filterStatus === "all"
          ? cachedBookings
          : cachedBookings.filter((b) => b.status === filterStatus);

      if (confirmationBox) {
        const target =
          (selectedBookingId && cachedBookings.find((b) => b.booking_id === selectedBookingId)) ||
          cachedBookings.find((b) => b.status === "Accepted");
        const html = target ? renderBookingConfirmationHtml(target) : "";
        confirmationBox.innerHTML = html;
        confirmationBox.classList.toggle("is-hidden", !html);
      }

      if (cachedBookings.length === 0) {
        trackerContainer.innerHTML = `
          <div class="empty-state">
            <h3>No Bookings Submitted Yet</h3>
            <p>Submit the booking form to generate a unique Booking ID and track status updates here.</p>
          </div>
        `;
        return;
      }

      if (list.length === 0) {
        trackerContainer.innerHTML = `
          <div class="empty-state">
            <h3>No ${escapeHtmlSafe(filterStatus)} Bookings</h3>
            <p>Select "All Statuses" to view your other bookings.</p>
          </div>
        `;
        return;
      }

      trackerContainer.innerHTML = `
        <div class="bookings-list">
          ${list
            .map((b) => {
              const hasContact = Boolean(b.contact_links);
              const contactLine = hasContact
                ? `<div class="privacy-unlocked"><strong>Assistant Phone:</strong> ${escapeHtmlSafe(
                    b.assistant_phone || "Not provided"
                  )}</div>`
                : `<div class="privacy-locked">Assistant phone number hidden until booking is Accepted</div>`;

              const cancelBtn =
                b.status === "Pending"
                  ? `<button type="button" class="btn btn-outline-navy btn-sm btn-bk-cancel" data-booking-id="${escapeHtmlSafe(
                      b.booking_id
                    )}">Cancel</button>`
                  : "";

              const contactBtn = hasContact
                ? `<button type="button" class="btn btn-primary btn-sm btn-bk-confirm-view" data-booking-id="${escapeHtmlSafe(
                    b.booking_id
                  )}">Contact Assistant</button>`
                : "";

              return `
                <article class="booking-item">
                  <div class="booking-main">
                    <div class="booking-service">
                      ${escapeHtmlSafe(b.service_category)} &bull;
                      <span class="request-id-pill" style="margin-bottom:0;">${escapeHtmlSafe(
                        b.booking_id
                      )}</span>
                    </div>
                    <div class="booking-details">
                      <strong>Customer:</strong> ${escapeHtmlSafe(b.customer_name)} &bull;
                      <strong>Assistant:</strong> ${escapeHtmlSafe(b.assistant_name)}<br />
                      <strong>When:</strong> ${escapeHtmlSafe(b.booking_date)} at ${escapeHtmlSafe(
                b.booking_time
              )} &bull; <strong>Location:</strong> ${escapeHtmlSafe(b.location)}<br />
                      <strong>Requirements:</strong> ${escapeHtmlSafe(b.additional_requirements)}
                    </div>
                    ${contactLine}
                  </div>
                  <div class="booking-actions">
                    <span class="status-badge ${statusBadgeClass(b.status)}">${escapeHtmlSafe(
                b.status
              )}</span>
                    ${contactBtn}
                    ${cancelBtn}
                  </div>
                </article>
              `;
            })
            .join("")}
        </div>
      `;
    }

    async function refreshTrackerFromServer(selectedBookingId = "") {
      if (!token || !session || session.role !== "customer") {
        renderTrackerView();
        return;
      }
      try {
        cachedBookings = await fetchBookings();
        renderTrackerView(selectedBookingId);
      } catch (err) {
        if (trackerContainer) {
          trackerContainer.innerHTML = `<div class="empty-state"><h3>Unable to Load Bookings</h3><p>${escapeHtmlSafe(
            err.message
          )}</p></div>`;
        }
      }
    }

    if (statusFilterSelect) {
      statusFilterSelect.addEventListener("change", () => renderTrackerView());
    }

    if (trackerContainer) {
      trackerContainer.addEventListener("click", async (event) => {
        const contactBtn = event.target.closest(".btn-bk-confirm-view");
        if (contactBtn) {
          renderTrackerView(contactBtn.dataset.bookingId);
          if (confirmationBox) {
            confirmationBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
          return;
        }
        const cancelBtn = event.target.closest(".btn-bk-cancel");
        if (!cancelBtn) return;
        try {
          await cancelBooking(cancelBtn.dataset.bookingId);
          await refreshTrackerFromServer();
        } catch (err) {
          if (feedbackBanner) {
            feedbackBanner.className = "form-feedback show error";
            feedbackBanner.textContent = err.message;
          }
        }
      });
    }

    bookingForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!token || !session || session.role !== "customer") {
        if (feedbackBanner) {
          feedbackBanner.className = "form-feedback show error";
          feedbackBanner.textContent = "Please sign in as a Customer before submitting a booking.";
        }
        return;
      }

      if (feedbackBanner) {
        feedbackBanner.className = "form-feedback";
        feedbackBanner.textContent = "";
      }

      const customerName = customerNameInput ? customerNameInput.value.trim() : "";
      const assistantVal = assistantSelect ? assistantSelect.value : "";
      const service = serviceSelect ? serviceSelect.value : "";
      const dateVal = dateInput ? dateInput.value : "";
      const timeVal = timeInput ? timeInput.value : "";
      const locationVal = locationInput ? locationInput.value.trim() : "";
      const reqVal = requirementsInput ? requirementsInput.value.trim() : "";

      let hasError = false;
      if (customerName.length < 2) {
        setError(customerNameInput, "bkCustomerNameError", "Enter customer full name.");
        hasError = true;
      }
      if (!assistantVal) {
        setError(assistantSelect, "bkAssistantError", "Please choose an assistant or open request.");
        hasError = true;
      }
      if (!service) {
        setError(serviceSelect, "bkServiceError", "Please select a service category.");
        hasError = true;
      }
      if (!dateVal) {
        setError(dateInput, "bkDateError", "Please choose a booking date.");
        hasError = true;
      } else if (isPastDate(dateVal)) {
        setError(dateInput, "bkDateError", "Booking dates in the past are not allowed.");
        hasError = true;
      }
      if (!timeVal) {
        setError(timeInput, "bkTimeError", "Please choose a preferred time.");
        hasError = true;
      } else if (dateVal && isPastDateTime(dateVal, timeVal)) {
        setError(timeInput, "bkTimeError", "Please choose a future time for today's date.");
        hasError = true;
      }
      if (locationVal.length < 2) {
        setError(locationInput, "bkLocationError", "Enter the service location.");
        hasError = true;
      }
      if (reqVal.length < 5) {
        setError(
          requirementsInput,
          "bkRequirementsError",
          "Please describe your requirements (at least 5 characters)."
        );
        hasError = true;
      }

      if (hasError) {
        if (feedbackBanner) {
          feedbackBanner.className = "form-feedback show error";
          feedbackBanner.textContent = "Please correct the highlighted fields before submitting.";
        }
        return;
      }

      const submitBtn = bookingForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const created = await createBooking({
          assistantId: assistantVal === "any" ? null : assistantVal,
          service,
          date: dateVal,
          timeSlot: timeVal,
          duration: "As requested",
          location: locationVal,
          notes: reqVal
        });

        if (feedbackBanner) {
          feedbackBanner.className = "form-feedback show success";
          feedbackBanner.textContent = `Booking saved! Unique Booking ID: ${created.booking_id} (Status: Pending).`;
        }

        if (previewCard) {
          previewCard.classList.remove("is-hidden");
          previewCard.innerHTML = `
            <div class="booking-confirm-box">
              <div class="booking-confirm-top">
                <span class="request-id-pill">Booking ID: ${escapeHtmlSafe(created.booking_id)}</span>
                <span class="status-badge status-pending">Pending</span>
              </div>
              <h3>${escapeHtmlSafe(created.service_category)}</h3>
              <p>
                <strong>Customer:</strong> ${escapeHtmlSafe(created.customer_name)}<br />
                <strong>Assistant:</strong> ${escapeHtmlSafe(created.assistant_name)}<br />
                <strong>Schedule:</strong> ${escapeHtmlSafe(created.booking_date)} at ${escapeHtmlSafe(
            created.booking_time
          )}<br />
                <strong>Location:</strong> ${escapeHtmlSafe(created.location)}
              </p>
              <div class="privacy-locked">
                Assistant phone number stays private until the assistant accepts this request.
              </div>
            </div>
          `;
        }

        bookingForm.reset();
        if (dateInput) dateInput.min = todayISO;
        if (customerNameInput && session.fullName) customerNameInput.value = session.fullName;
        if (customerEmailInput && session.email) customerEmailInput.value = session.email;
        if (locationInput && session.location) locationInput.value = session.location;

        await refreshTrackerFromServer();
      } catch (err) {
        if (feedbackBanner) {
          feedbackBanner.className = "form-feedback show error";
          feedbackBanner.textContent = err.message || "Unable to save booking.";
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    await refreshTrackerFromServer();
  }

  window.SahaayaBookings = {
    SERVICE_CATEGORIES,
    getTodayLocalISO,
    isPastDate,
    isPastDateTime,
    fetchAvailableAssistants,
    fetchBookings,
    createBooking,
    acceptBooking,
    rejectBooking,
    completeBooking,
    cancelBooking,
    fetchAuthorizedCustomerDetails,
    updateAdminBookingStatus,
    renderBookingConfirmationHtml
  };

  initBookingPage();
})();

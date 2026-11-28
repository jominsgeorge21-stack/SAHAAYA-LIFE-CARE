/* ==========================================================================
   SAHAAYA — Static Host Fallback Adapter (Netlify / Static Preview Support)
   Script: js/static-fallback.js
   Activates ONLY when the frontend is deployed on a static host (e.g.
   *.netlify.app) with no Django backend attached (non-JSON HTTP 404 on /api/).
   Starts completely empty: ZERO fake users or fake bookings are preloaded.
   ========================================================================== */

(() => {
  "use strict";

  const STORAGE_KEYS = {
    USERS: "sahaaya_users",
    TOKENS: "sahaaya_static_tokens",
    BOOKINGS: "sahaaya_bookings",
    NOTIFICATIONS: "sahaaya_notifications",
    FEEDBACK: "sahaaya_feedback",
    ACTIVITY: "sahaaya_activity",
    SETTINGS: "sahaaya_platform_settings"
  };

  const VALID_SERVICES = new Set([
    "Daily Errands & Shopping",
    "Elder & Companion Care",
    "Appointment & Travel Escort",
    "Scheduling & Admin Support",
    "Home Organization & Setup",
    "Event & Hospitality Help"
  ]);

  function readList(key) {
    try {
      const raw = window.localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeJson(key, val) {
    window.localStorage.setItem(key, JSON.stringify(val));
  }

  function readSettings() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEYS.SETTINGS);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        require_assistant_approval: Boolean(parsed.require_assistant_approval),
        enable_activity_log: parsed.enable_activity_log !== false,
        admin_notifications: parsed.admin_notifications !== false
      };
    } catch {
      return {
        require_assistant_approval: false,
        enable_activity_log: true,
        admin_notifications: true
      };
    }
  }

  async function hashPassword(password) {
    const str = String(password || "");
    if (window.crypto && window.crypto.subtle && typeof TextEncoder !== "undefined") {
      const buf = new TextEncoder().encode(`sahaaya:${str}`);
      const digest = await window.crypto.subtle.digest("SHA-256", buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
    let h = 0;
    for (let i = 0; i < str.length; i += 1) {
      h = (h * 31 + str.charCodeAt(i)) | 0;
    }
    return `fallback_${Math.abs(h)}`;
  }

  function makeToken() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID().replace(/-/g, "");
    }
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  }

  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatDisplayTime(timeStr) {
    if (/^\d{2}:\d{2}$/.test(timeStr || "")) {
      const [hh, mm] = timeStr.split(":").map(Number);
      const period = hh >= 12 ? "PM" : "AM";
      const h12 = hh % 12 === 0 ? 12 : hh % 12;
      return `${h12}:${String(mm).padStart(2, "0")} ${period}`;
    }
    return String(timeStr || "").trim();
  }

  function apiError(message, statusCode = 400) {
    const err = new Error(message);
    err.status = statusCode;
    return err;
  }

  function nextNumericId(items) {
    return items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
  }

  function generateBookingId(existingBookings) {
    const stamp = getTodayISO().replace(/-/g, "");
    const existing = new Set(existingBookings.map((b) => b.booking_id));
    for (let i = 0; i < 30; i += 1) {
      const code = Math.floor(1000 + Math.random() * 9000);
      const candidate = `SAH-${stamp}-${code}`;
      if (!existing.has(candidate)) return candidate;
    }
    return `SAH-${stamp}-${Date.now().toString().slice(-4)}`;
  }

  function pushNotification({ recipientId, title, message, type = "booking", bookingId = null }) {
    if (!recipientId) return;
    const all = readList(STORAGE_KEYS.NOTIFICATIONS);
    all.unshift({
      id: nextNumericId(all),
      recipient_id: recipientId,
      title,
      message,
      notification_type: type,
      booking_id: bookingId,
      is_read: false,
      created_at: new Date().toISOString()
    });
    writeJson(STORAGE_KEYS.NOTIFICATIONS, all);
  }

  function buildContactLinks(booking, assistantUser) {
    if (!booking || !["Accepted", "Completed"].includes(booking.status) || !assistantUser) {
      return null;
    }
    const rawPhone = String(assistantUser.phone || "").trim();
    const dialDigits = rawPhone.replace(/[^\d+]/g, "");
    const waDigits = rawPhone.replace(/\D/g, "");
    const hasValid = waDigits.length >= 7;
    const msg =
      `Hello ${assistantUser.full_name}, I am ${booking.customer_name} regarding my ` +
      `SAHAAYA booking ${booking.booking_id} (${booking.service_category}) scheduled for ` +
      `${booking.booking_date} at ${booking.booking_time}.`;
    const encoded = encodeURIComponent(msg);
    return {
      has_valid_phone: hasValid,
      prefilled_message: msg,
      whatsapp_url: hasValid ? `https://wa.me/${waDigits}?text=${encoded}` : "",
      sms_url: hasValid ? `sms:${dialDigits}?body=${encoded}` : "",
      tel_url: hasValid ? `tel:${dialDigits}` : ""
    };
  }

  function serializeBookingForRole(booking, role, users) {
    const customer = users.find((u) => u.id === booking.customer_id);
    const assistant = booking.assistant_id
      ? users.find((u) => u.id === booking.assistant_id)
      : null;

    if (role === "assistant") {
      const authorized =
        ["Accepted", "Completed"].includes(booking.status) &&
        Boolean(assistant && booking.assistant_id === assistant.id);
      return {
        id: booking.id,
        booking_id: booking.booking_id,
        customer_name: customer ? customer.full_name : booking.customer_name,
        service_category: booking.service_category,
        booking_date: booking.booking_date,
        booking_time: booking.booking_time,
        duration: booking.duration,
        additional_requirements: booking.additional_requirements,
        status: booking.status,
        created_at: booking.created_at,
        accepted_at: booking.accepted_at || null,
        completed_at: booking.completed_at || null,
        is_authorized_details: authorized,
        customer_details: authorized && customer
          ? {
              customer_name: customer.full_name,
              customer_email: customer.email,
              customer_phone: customer.phone || "Not provided",
              location: booking.location
            }
          : null
      };
    }

    const isUnlocked = ["Accepted", "Completed"].includes(booking.status) && Boolean(assistant);
    return {
      id: booking.id,
      booking_id: booking.booking_id,
      customer_name: customer ? customer.full_name : booking.customer_name,
      assistant_id: assistant ? assistant.id : null,
      assistant_name: assistant
        ? assistant.full_name
        : "Open Request (Next Available Assistant)",
      assistant_phone: isUnlocked ? assistant.phone || "Not provided" : null,
      contact_links: buildContactLinks(booking, assistant),
      service_category: booking.service_category,
      booking_date: booking.booking_date,
      booking_time: booking.booking_time,
      duration: booking.duration,
      location: booking.location,
      additional_requirements: booking.additional_requirements,
      status: booking.status,
      created_at: booking.created_at,
      accepted_at: booking.accepted_at || null,
      completed_at: booking.completed_at || null
    };
  }

  function resolveCurrentUser(tokenHeader) {
    const rawToken =
      tokenHeader || (window.SahaayaAPI ? window.SahaayaAPI.getToken() : "");
    if (!rawToken) return null;
    try {
      const tokens = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.TOKENS) || "{}");
      const userId = tokens[rawToken];
      if (!userId) return null;
      return readList(STORAGE_KEYS.USERS).find((u) => u.id === userId) || null;
    } catch {
      return null;
    }
  }

  function saveTokenForUser(userId) {
    const token = makeToken();
    try {
      const tokens = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.TOKENS) || "{}");
      tokens[token] = userId;
      window.localStorage.setItem(STORAGE_KEYS.TOKENS, JSON.stringify(tokens));
    } catch {
      window.localStorage.setItem(STORAGE_KEYS.TOKENS, JSON.stringify({ [token]: userId }));
    }
    return token;
  }

  function buildMinimalPdfBlob(title, lines) {
    const sanitize = (s) =>
      String(s || "")
        .replace(/[^\x20-\x7E]/g, "-")
        .replace(/\\/g, "\\\\")
        .replace(/\(/g, "\\(")
        .replace(/\)/g, "\\)");

    const wrappedLines = [];
    lines.forEach((raw) => {
      const clean = String(raw || "");
      if (clean.length <= 84) {
        wrappedLines.push(clean);
        return;
      }
      for (let i = 0; i < clean.length; i += 84) {
        wrappedLines.push(clean.slice(i, i + 84));
      }
    });

    const streamOps = ["BT", "/F1 14 Tf", "48 790 Td", `(${sanitize(title)}) Tj`, "/F1 10 Tf"];
    wrappedLines.slice(0, 40).forEach((line, idx) => {
      const step = idx === 0 ? -24 : -16;
      streamOps.push(`0 ${step} Td (${sanitize(line)}) Tj`);
    });
    streamOps.push("ET");
    const streamData = streamOps.join("\n");

    const objects = [
      "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
      "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
      "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
      `4 0 obj << /Length ${streamData.length} >>\nstream\n${streamData}\nendstream\nendobj\n`,
      "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n"
    ];

    let body = "%PDF-1.4\n";
    const offsets = [0];
    objects.forEach((obj) => {
      offsets.push(body.length);
      body += obj;
    });
    const xrefStart = body.length;
    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i += 1) {
      body += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
    return new Blob([body], { type: "application/pdf" });
  }

  async function handle(rawPath, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const [pathname, queryStr = ""] = String(rawPath || "").split("?");
    const params = new URLSearchParams(queryStr);
    const body =
      options.body && typeof options.body === "string"
        ? JSON.parse(options.body || "{}")
        : {};
    const token =
      !options.skipAuth && window.SahaayaAPI ? window.SahaayaAPI.getToken() : "";
    const currentUser = !options.skipAuth ? resolveCurrentUser(token) : null;

    // 1. Register
    if (pathname === "/api/accounts/register/" && method === "POST") {
      const role = String(body.role || "").trim().toLowerCase();
      if (role === "admin") {
        throw apiError("Administrator accounts cannot be created through public registration.", 403);
      }
      if (!["customer", "assistant"].includes(role)) {
        throw apiError("Select Customer or Personal Assistant role.", 400);
      }
      const email = String(body.email || "").trim().toLowerCase();
      const fullName = String(body.full_name || "").trim();
      const phone = String(body.phone || "").trim();
      const location = String(body.location || "").trim();
      const password = String(body.password || "");

      if (fullName.length < 2) throw apiError("full name: Enter at least 2 characters.", 400);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw apiError("email: Enter a valid email.", 400);
      if (!/^\+?\d{10,15}$/.test(phone.replace(/[\s\-().]/g, ""))) {
        throw apiError("phone: Enter a valid phone number (10 to 15 digits).", 400);
      }
      if (location.length < 2) throw apiError("location: Enter your location.", 400);
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        throw apiError("password: Use at least 8 characters with letters and numbers.", 400);
      }

      const users = readList(STORAGE_KEYS.USERS);
      if (users.some((u) => u.email === email)) {
        throw apiError("email: An account with this email is already registered.", 400);
      }

      const newUser = {
        id: nextNumericId(users),
        email,
        full_name: fullName,
        phone,
        location,
        role,
        password_hash: await hashPassword(password),
        is_active: true,
        date_joined: new Date().toISOString(),
        preferred_service: "",
        booking_notifications: true,
        reminder_notifications: true
      };

      if (role === "assistant") {
        const services = Array.isArray(body.services) ? body.services : [];
        const availability = Array.isArray(body.availability) ? body.availability : [];
        const experience = String(body.experience || "").trim();
        if (services.length === 0 || services.some((s) => !VALID_SERVICES.has(s))) {
          throw apiError("services: Select at least one valid service category.", 400);
        }
        if (!experience) throw apiError("experience: Select your experience level.", 400);
        if (availability.length === 0) throw apiError("availability: Select at least one availability window.", 400);
        newUser.services = services;
        newUser.experience = experience;
        newUser.availability = availability;
        newUser.availability_note = "";
        newUser.is_accepting_bookings = true;
        newUser.filter_by_offered_services = false;
        newUser.approval_status = "Approved";
      }

      users.push(newUser);
      writeJson(STORAGE_KEYS.USERS, users);
      return {
        message: "Account registered successfully.",
        user: {
          id: newUser.id,
          email: newUser.email,
          full_name: newUser.full_name,
          role: newUser.role,
          location: newUser.location
        }
      };
    }

    // 2. Login
    if (pathname === "/api/accounts/login/" && method === "POST") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const requestedRole = String(body.role || "").trim().toLowerCase();

      if (requestedRole === "admin") {
        throw apiError(
          "Admin login requires a live Django backend server (run 'python manage.py runserver' at http://127.0.0.1:8000 or set SAHAAYA_API_BASE). Static hosting cannot store or create Admin accounts.",
          403
        );
      }

      const users = readList(STORAGE_KEYS.USERS);
      const user = users.find((u) => u.email === email);
      if (!user) {
        if (users.length === 0) {
          throw apiError(
            "No accounts exist in this static browser yet. Click 'Register' to create your Customer or Assistant account on this live site.",
            400
          );
        }
        throw apiError(
          "No account found for this email in this browser. Register an account on this site first or verify your email.",
          400
        );
      }
      const digest = await hashPassword(password);
      if (user.password_hash !== digest) {
        throw apiError("Invalid password. Please verify your case-sensitive password.", 400);
      }
      if (requestedRole && user.role !== requestedRole) {
        throw apiError(
          `This account belongs to the '${user.role}' role. Select the matching role tab.`,
          400
        );
      }
      if (user.role === "assistant" && user.approval_status === "Rejected") {
        throw apiError("Your Personal Assistant application was declined.", 400);
      }

      const issuedToken = saveTokenForUser(user.id);
      return {
        token: issuedToken,
        user: {
          id: user.id,
          email: user.email,
          full_name: user.full_name,
          phone: user.phone,
          location: user.location,
          role: user.role,
          approval_status: user.approval_status || ""
        },
        redirect_to:
          user.role === "assistant"
            ? "assistant-dashboard.html"
            : user.role === "admin"
              ? "admin-dashboard.html"
              : "customer-dashboard.html"
      };
    }

    // 3. Logout & Session Token
    if (pathname === "/api/accounts/logout/" && method === "POST") {
      try {
        const tokens = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.TOKENS) || "{}");
        if (token) delete tokens[token];
        window.localStorage.setItem(STORAGE_KEYS.TOKENS, JSON.stringify(tokens));
      } catch {
        // Ignore cleanup errors
      }
      return { message: "Logged out successfully." };
    }

    if (pathname === "/api/accounts/session-token/" && method === "GET") {
      return { authenticated: false };
    }

    // 4. Public Assistants List
    if (pathname === "/api/assistants/" && method === "GET") {
      const search = (params.get("search") || "").trim().toLowerCase();
      const service = (params.get("service") || "").trim();
      const users = readList(STORAGE_KEYS.USERS).filter(
        (u) =>
          u.role === "assistant" &&
          u.is_active !== false &&
          u.is_accepting_bookings !== false &&
          u.approval_status !== "Rejected"
      );
      const filtered = users.filter((u) => {
        const services = Array.isArray(u.services) ? u.services : [];
        if (service && !services.includes(service)) return false;
        if (!search) return true;
        return [u.full_name, u.location, u.experience, ...services]
          .join(" ")
          .toLowerCase()
          .includes(search);
      });
      return filtered.map((u) => ({
        id: u.id,
        profile_id: u.id,
        full_name: u.full_name,
        location: u.location,
        services: u.services || [],
        experience: u.experience || "",
        availability: u.availability || [],
        is_accepting_bookings: u.is_accepting_bookings !== false,
        approval_status: u.approval_status || "Approved"
      }));
    }

    // 5. Public Feedback
    if (pathname === "/api/notifications/feedback/" && method === "POST") {
      const name = String(body.sender_name || "").trim();
      const email = String(body.sender_email || "").trim();
      const message = String(body.message || "").trim();
      if (name.length < 2) throw apiError("Enter your full name.", 400);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw apiError("Enter a valid email.", 400);
      if (message.length < 10) throw apiError("Message must be at least 10 characters long.", 400);
      const all = readList(STORAGE_KEYS.FEEDBACK);
      const item = {
        id: nextNumericId(all),
        feedback_id: `FB-${Date.now().toString().slice(-6)}`,
        sender_name: name,
        sender_email: email,
        topic: String(body.topic || "General Support"),
        message,
        status: "Open",
        created_at: new Date().toISOString()
      };
      all.unshift(item);
      writeJson(STORAGE_KEYS.FEEDBACK, all);
      return item;
    }

    // Authenticated endpoints require valid user
    if (!currentUser) {
      throw apiError("Authentication credentials were not provided.", 401);
    }

    if (pathname === "/api/accounts/change-password/" && method === "POST") {
      const users = readList(STORAGE_KEYS.USERS);
      const index = users.findIndex((user) => user.id === currentUser.id);
      if (index === -1) throw apiError("Account not found.", 404);
      if (users[index].password_hash !== await hashPassword(body.current_password)) {
        throw apiError("Current password is incorrect.", 400);
      }

      const newPassword = String(body.new_password || "");
      if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        throw apiError("new password: Use at least 8 characters with a letter and a number.", 400);
      }
      if (newPassword !== String(body.confirm_password || "")) {
        throw apiError("confirm password: New passwords do not match.", 400);
      }
      const newPasswordHash = await hashPassword(newPassword);
      if (newPasswordHash === users[index].password_hash) {
        throw apiError("new password: Choose a password you have not used before.", 400);
      }

      users[index].password_hash = newPasswordHash;
      writeJson(STORAGE_KEYS.USERS, users);
      return { message: "Password changed successfully." };
    }

    // 6. Profile GET / PATCH
    const sanitizeCustomerProfile = (u) => ({
      id: u.id,
      email: u.email,
      full_name: u.full_name,
      phone: u.phone,
      location: u.location,
      role: u.role,
      date_joined: u.date_joined,
      preferred_service: u.preferred_service || "",
      booking_notifications: u.booking_notifications !== false,
      reminder_notifications: u.reminder_notifications !== false
    });

    const sanitizeAssistantProfile = (u) => ({
      id: u.id,
      email: u.email,
      full_name: u.full_name,
      phone: u.phone,
      location: u.location,
      role: u.role,
      experience: u.experience || "",
      services: Array.isArray(u.services) ? u.services : [],
      availability: Array.isArray(u.availability) ? u.availability : [],
      availability_note: u.availability_note || "",
      is_accepting_bookings: u.is_accepting_bookings !== false,
      filter_by_offered_services: Boolean(u.filter_by_offered_services),
      booking_notifications: u.booking_notifications !== false,
      approval_status: u.approval_status || "Approved"
    });

    if (pathname === "/api/accounts/profile/") {
      if (method === "PATCH") {
        const users = readList(STORAGE_KEYS.USERS);
        const idx = users.findIndex((u) => u.id === currentUser.id);
        if (idx === -1) throw apiError("Account not found.", 404);
        if (body.full_name !== undefined) {
          const nextName = String(body.full_name).trim();
          if (nextName.length < 2) throw apiError("full name: Enter at least 2 characters.", 400);
          users[idx].full_name = nextName;
        }
        if (body.phone !== undefined) {
          const nextPhone = String(body.phone).trim();
          if (nextPhone && !/^\+?\d{10,15}$/.test(nextPhone.replace(/[\s\-().]/g, ""))) {
            throw apiError("phone: Enter a valid phone number (10 to 15 digits).", 400);
          }
          users[idx].phone = nextPhone;
        }
        if (body.location !== undefined) {
          const nextLoc = String(body.location).trim();
          if (nextLoc.length < 2) throw apiError("location: Enter a valid location.", 400);
          users[idx].location = nextLoc;
        }
        if (body.preferred_service !== undefined) users[idx].preferred_service = String(body.preferred_service);
        if (body.booking_notifications !== undefined) users[idx].booking_notifications = Boolean(body.booking_notifications);
        if (body.reminder_notifications !== undefined) users[idx].reminder_notifications = Boolean(body.reminder_notifications);
        writeJson(STORAGE_KEYS.USERS, users);
        return sanitizeCustomerProfile(users[idx]);
      }
      return sanitizeCustomerProfile(currentUser);
    }

    // 7. Assistant Self Profile (/api/assistants/me/)
    if (pathname === "/api/assistants/me/") {
      if (currentUser.role !== "assistant") throw apiError("Personal Assistant role required.", 403);
      if (method === "PATCH") {
        const users = readList(STORAGE_KEYS.USERS);
        const idx = users.findIndex((u) => u.id === currentUser.id);
        if (idx === -1) throw apiError("Profile not found.", 404);
        const target = users[idx];
        const nextAccepting =
          body.is_accepting_bookings !== undefined
            ? Boolean(body.is_accepting_bookings)
            : target.is_accepting_bookings !== false;
        const nextAvail = body.availability !== undefined ? body.availability : target.availability || [];
        if (nextAccepting && (!Array.isArray(nextAvail) || nextAvail.length === 0)) {
          throw apiError("Select at least one availability window while accepting bookings.", 400);
        }
        if (body.full_name !== undefined) {
          const nextName = String(body.full_name).trim();
          if (nextName.length < 2) throw apiError("full name: Enter at least 2 characters.", 400);
          target.full_name = nextName;
        }
        if (body.phone !== undefined) {
          const nextPhone = String(body.phone).trim();
          if (!/^\+?\d{10,15}$/.test(nextPhone.replace(/[\s\-().]/g, ""))) {
            throw apiError("phone: Enter a valid phone number (10 to 15 digits).", 400);
          }
          target.phone = nextPhone;
        }
        if (body.location !== undefined) {
          const nextLoc = String(body.location).trim();
          if (nextLoc.length < 2) throw apiError("location: Enter a valid location.", 400);
          target.location = nextLoc;
        }
        if (body.experience !== undefined) {
          const nextExp = String(body.experience).trim();
          if (!nextExp) throw apiError("experience: Select your experience level.", 400);
          target.experience = nextExp;
        }
        if (body.services !== undefined) {
          const nextServices = Array.isArray(body.services) ? body.services : [];
          if (nextServices.length === 0 || nextServices.some((s) => !VALID_SERVICES.has(s))) {
            throw apiError("services: Select at least one valid service category.", 400);
          }
          target.services = nextServices;
        }
        if (body.availability !== undefined) target.availability = body.availability;
        if (body.availability_note !== undefined) target.availability_note = String(body.availability_note);
        if (body.is_accepting_bookings !== undefined) target.is_accepting_bookings = Boolean(body.is_accepting_bookings);
        if (body.filter_by_offered_services !== undefined) target.filter_by_offered_services = Boolean(body.filter_by_offered_services);
        if (body.booking_notifications !== undefined) target.booking_notifications = Boolean(body.booking_notifications);
        writeJson(STORAGE_KEYS.USERS, users);
        return sanitizeAssistantProfile(target);
      }
      return sanitizeAssistantProfile(currentUser);
    }

    // 8. Bookings List & Create
    if (pathname === "/api/bookings/") {
      const users = readList(STORAGE_KEYS.USERS);
      const bookings = readList(STORAGE_KEYS.BOOKINGS);

      if (method === "GET") {
        if (currentUser.role === "assistant") {
          const offered = Array.isArray(currentUser.services) ? currentUser.services : [];
          const scoped = bookings.filter((b) => {
            if (b.status === "Pending") {
              const targeted = b.assistant_id === currentUser.id || b.assistant_id == null;
              if (!targeted) return false;
              if (currentUser.filter_by_offered_services && offered.length > 0) {
                return offered.includes(b.service_category);
              }
              return true;
            }
            return b.assistant_id === currentUser.id || b.rejected_by_id === currentUser.id;
          });
          return scoped.map((b) => serializeBookingForRole(b, "assistant", users));
        }
        const mine = bookings.filter((b) => b.customer_id === currentUser.id);
        return mine.map((b) => serializeBookingForRole(b, "customer", users));
      }

      if (method === "POST") {
        if (currentUser.role !== "customer") {
          throw apiError("Only Customer accounts can submit assistant booking requests.", 403);
        }
        const service = String(body.service_category || "").trim();
        const dateVal = String(body.booking_date || "").trim();
        const rawTime = String(body.booking_time || "").trim();
        const locationVal = String(body.location || "").trim();
        const reqVal = String(body.additional_requirements || "").trim();
        if (!VALID_SERVICES.has(service)) throw apiError("Select a valid SAHAAYA service category.", 400);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVal) || dateVal < getTodayISO()) {
          throw apiError("Booking dates in the past are not allowed.", 400);
        }
        if (dateVal === getTodayISO()) {
          const now = new Date();
          const nowMinutes = now.getHours() * 60 + now.getMinutes();
          if (/^\d{2}:\d{2}$/.test(rawTime)) {
            const [hh, mm] = rawTime.split(":").map(Number);
            if (hh * 60 + mm <= nowMinutes) {
              throw apiError("Please choose a future time for today's date.", 400);
            }
          } else {
            const slotEnd = {
              "Morning (8 AM – 12 PM)": 12 * 60,
              "Afternoon (12 PM – 4 PM)": 16 * 60,
              "Evening (4 PM – 8 PM)": 20 * 60
            }[rawTime];
            if (slotEnd !== undefined && nowMinutes >= slotEnd) {
              throw apiError(`'${rawTime}' has already passed for today. Choose a later slot or future date.`, 400);
            }
          }
        }
        if (!rawTime) throw apiError("Booking time is required.", 400);
        if (locationVal.length < 2) throw apiError("Enter a valid service location.", 400);
        if (reqVal.length < 5) throw apiError("Additional requirements must be at least 5 characters.", 400);

        const astId = body.assistant_id ? Number(body.assistant_id) : null;
        const targetAssistant = astId
          ? users.find((u) => u.id === astId && u.role === "assistant")
          : null;
        if (astId && !targetAssistant) {
          throw apiError("Selected personal assistant was not found.", 400);
        }
        if (
          targetAssistant &&
          (targetAssistant.is_accepting_bookings === false ||
            targetAssistant.approval_status === "Rejected")
        ) {
          throw apiError("Selected personal assistant is currently unavailable.", 400);
        }

        const record = {
          id: nextNumericId(bookings),
          booking_id: generateBookingId(bookings),
          customer_id: currentUser.id,
          customer_name: currentUser.full_name,
          assistant_id: targetAssistant ? targetAssistant.id : null,
          rejected_by_id: null,
          service_category: service,
          booking_date: dateVal,
          booking_time: formatDisplayTime(rawTime),
          duration: String(body.duration || "2 Hours"),
          location: locationVal,
          additional_requirements: reqVal,
          status: "Pending",
          created_at: new Date().toISOString(),
          accepted_at: null,
          completed_at: null
        };
        bookings.unshift(record);
        writeJson(STORAGE_KEYS.BOOKINGS, bookings);

        pushNotification({
          recipientId: currentUser.id,
          title: "Booking Request Submitted",
          message: `${record.booking_id}: ${record.service_category} on ${record.booking_date} (${record.booking_time}) is Pending.`,
          type: "booking",
          bookingId: record.booking_id
        });
        if (targetAssistant) {
          pushNotification({
            recipientId: targetAssistant.id,
            title: "New Booking Request",
            message: `${record.booking_id}: ${currentUser.full_name} requested ${record.service_category} on ${record.booking_date}.`,
            type: "request",
            bookingId: record.booking_id
          });
        } else {
          users
            .filter((u) => u.role === "assistant" && u.is_accepting_bookings !== false)
            .forEach((ap) => {
              pushNotification({
                recipientId: ap.id,
                title: "New Open Booking Request",
                message: `${record.booking_id}: ${currentUser.full_name} requested ${record.service_category} on ${record.booking_date}.`,
                type: "request",
                bookingId: record.booking_id
              });
            });
        }

        return serializeBookingForRole(record, "customer", users);
      }
    }

    // 9. Single Booking Actions (accept / reject / complete / cancel / customer-details / detail)
    const bookingMatch = pathname.match(
      /^\/api\/bookings\/([^/]+)\/(accept|reject|complete|cancel|customer-details)?\/?$/
    );
    if (bookingMatch) {
      const bookingId = decodeURIComponent(bookingMatch[1]);
      const action = bookingMatch[2] || "";
      const users = readList(STORAGE_KEYS.USERS);
      const bookings = readList(STORAGE_KEYS.BOOKINGS);
      const idx = bookings.findIndex((b) => b.booking_id === bookingId);
      if (idx === -1) throw apiError("Booking not found.", 404);
      const bk = bookings[idx];

      if (action === "customer-details" && method === "GET") {
        const authorized =
          currentUser.role === "assistant" &&
          bk.assistant_id === currentUser.id &&
          ["Accepted", "Completed"].includes(bk.status);
        if (!authorized) {
          throw apiError("Customer details are only accessible for authorized accepted bookings.", 403);
        }
        const cust = users.find((u) => u.id === bk.customer_id);
        return {
          booking_id: bk.booking_id,
          status: bk.status,
          customer_name: cust ? cust.full_name : bk.customer_name,
          customer_email: cust ? cust.email : "",
          customer_phone: cust ? cust.phone || "Not provided" : "Not provided",
          location: bk.location,
          service_category: bk.service_category,
          booking_date: bk.booking_date,
          booking_time: bk.booking_time,
          duration: bk.duration,
          additional_requirements: bk.additional_requirements
        };
      }

      if (action === "accept" && method === "POST") {
        if (currentUser.role !== "assistant") throw apiError("Assistant role required.", 403);
        if (bk.status !== "Pending") throw apiError(`Booking is already ${bk.status}.`, 400);
        if (bk.assistant_id && bk.assistant_id !== currentUser.id) {
          throw apiError("This request belongs to a different assistant.", 403);
        }
        bk.status = "Accepted";
        bk.assistant_id = currentUser.id;
        bk.accepted_at = new Date().toISOString();
        writeJson(STORAGE_KEYS.BOOKINGS, bookings);
        pushNotification({
          recipientId: bk.customer_id,
          title: "Booking Accepted",
          message: `${currentUser.full_name} accepted ${bk.booking_id} (${bk.service_category}). Assistant phone unlocked.`,
          type: "status",
          bookingId: bk.booking_id
        });
        return serializeBookingForRole(bk, "assistant", users);
      }

      if (action === "reject" && method === "POST") {
        if (currentUser.role !== "assistant") throw apiError("Assistant role required.", 403);
        if (bk.status !== "Pending") throw apiError(`Booking is already ${bk.status}.`, 400);
        if (bk.assistant_id && bk.assistant_id !== currentUser.id) {
          throw apiError("This request belongs to a different assistant.", 403);
        }
        bk.status = "Rejected";
        bk.rejected_by_id = currentUser.id;
        writeJson(STORAGE_KEYS.BOOKINGS, bookings);
        pushNotification({
          recipientId: bk.customer_id,
          title: "Booking Request Rejected",
          message: `Request ${bk.booking_id} (${bk.service_category}) was rejected.`,
          type: "status",
          bookingId: bk.booking_id
        });
        return serializeBookingForRole(bk, "assistant", users);
      }

      if (action === "complete" && method === "POST") {
        if (currentUser.role !== "assistant" || bk.assistant_id !== currentUser.id) {
          throw apiError("Not authorized to complete this booking.", 403);
        }
        if (bk.status !== "Accepted") throw apiError("Only Accepted bookings can be completed.", 400);
        bk.status = "Completed";
        bk.completed_at = new Date().toISOString();
        writeJson(STORAGE_KEYS.BOOKINGS, bookings);
        pushNotification({
          recipientId: bk.customer_id,
          title: "Booking Completed",
          message: `Your ${bk.service_category} booking (${bk.booking_id}) has been marked Completed.`,
          type: "status",
          bookingId: bk.booking_id
        });
        pushNotification({
          recipientId: currentUser.id,
          title: "Booking Completed",
          message: `Booking ${bk.booking_id} (${bk.service_category}) marked Completed.`,
          type: "status",
          bookingId: bk.booking_id
        });
        return { booking_id: bk.booking_id, status: bk.status };
      }

      if (action === "cancel" && method === "POST") {
        if (bk.customer_id !== currentUser.id) throw apiError("You can only cancel your own bookings.", 403);
        if (bk.status !== "Pending") throw apiError("Only Pending bookings can be cancelled.", 400);
        bk.status = "Cancelled";
        writeJson(STORAGE_KEYS.BOOKINGS, bookings);
        pushNotification({
          recipientId: bk.customer_id,
          title: "Booking Cancelled",
          message: `Your ${bk.service_category} request (${bk.booking_id}) has been cancelled.`,
          type: "status",
          bookingId: bk.booking_id
        });
        return serializeBookingForRole(bk, "customer", users);
      }

      if (!action && method === "GET") {
        if (currentUser.role === "customer" && bk.customer_id === currentUser.id) {
          return serializeBookingForRole(bk, "customer", users);
        }
        if (
          currentUser.role === "assistant" &&
          (bk.assistant_id === currentUser.id || bk.rejected_by_id === currentUser.id)
        ) {
          return serializeBookingForRole(bk, "assistant", users);
        }
        throw apiError("Permission denied.", 403);
      }
    }

    // 10. Notifications Inbox
    if (pathname === "/api/notifications/" && method === "GET") {
      const mine = readList(STORAGE_KEYS.NOTIFICATIONS).filter(
        (n) => n.recipient_id === currentUser.id
      );
      const unreadCount = mine.filter((n) => !n.is_read).length;
      const unreadOnly = (params.get("unread") || "").toLowerCase() === "true";
      return {
        unread_count: unreadCount,
        notifications: unreadOnly ? mine.filter((n) => !n.is_read) : mine
      };
    }

    const markReadMatch = pathname.match(/^\/api\/notifications\/(\d+)\/read\/$/);
    if (markReadMatch && method === "POST") {
      const notifId = Number(markReadMatch[1]);
      const all = readList(STORAGE_KEYS.NOTIFICATIONS);
      const target = all.find((n) => n.id === notifId && n.recipient_id === currentUser.id);
      if (!target) throw apiError("Notification not found.", 404);
      target.is_read = true;
      writeJson(STORAGE_KEYS.NOTIFICATIONS, all);
      return target;
    }

    if (pathname === "/api/notifications/mark-all-read/" && method === "POST") {
      const all = readList(STORAGE_KEYS.NOTIFICATIONS).map((n) =>
        n.recipient_id === currentUser.id ? { ...n, is_read: true } : n
      );
      writeJson(STORAGE_KEYS.NOTIFICATIONS, all);
      return { marked_read: all.length };
    }

    if (pathname === "/api/notifications/clear/" && method === "DELETE") {
      const remaining = readList(STORAGE_KEYS.NOTIFICATIONS).filter(
        (n) => n.recipient_id !== currentUser.id
      );
      writeJson(STORAGE_KEYS.NOTIFICATIONS, remaining);
      return { deleted: true };
    }

    // 11. Reports Summary & PDF
    if (pathname === "/api/reports/summary/" || pathname === "/api/reports/customer/" || pathname === "/api/reports/assistant/") {
      const users = readList(STORAGE_KEYS.USERS);
      const bookings = readList(STORAGE_KEYS.BOOKINGS);
      const role = currentUser.role;
      const scoped =
        role === "assistant"
          ? bookings.filter(
              (b) =>
                b.assistant_id === currentUser.id ||
                b.rejected_by_id === currentUser.id ||
                (b.status === "Pending" && b.assistant_id == null)
            )
          : bookings.filter((b) => b.customer_id === currentUser.id);
      const stats = {
        total: scoped.length,
        pending: scoped.filter((b) => b.status === "Pending").length,
        accepted: scoped.filter((b) => b.status === "Accepted").length,
        rejected: scoped.filter((b) => b.status === "Rejected").length,
        cancelled: scoped.filter((b) => b.status === "Cancelled").length,
        completed: scoped.filter((b) => b.status === "Completed").length
      };
      return {
        role,
        stats,
        bookings: scoped.map((b) => serializeBookingForRole(b, role, users))
      };
    }

    throw apiError("This action requires a live Django backend connection.", 404);
  }

  async function handlePdfDownload(rawPath) {
    const token = window.SahaayaAPI ? window.SahaayaAPI.getToken() : "";
    const currentUser = resolveCurrentUser(token);
    if (!currentUser) {
      throw apiError("Sign in first to generate a PDF report.", 401);
    }
    const [pathname] = String(rawPath || "").split("?");
    if (pathname === "/api/reports/admin/pdf/" && currentUser.role !== "admin") {
      throw apiError("Administrator access required for admin PDF reports.", 403);
    }
    if (pathname === "/api/reports/customer/pdf/" && currentUser.role !== "customer") {
      throw apiError("Customer account required for customer PDF reports.", 403);
    }
    if (pathname === "/api/reports/assistant/pdf/" && currentUser.role !== "assistant") {
      throw apiError("Personal Assistant account required for assistant PDF reports.", 403);
    }
    const users = readList(STORAGE_KEYS.USERS);
    const bookings = readList(STORAGE_KEYS.BOOKINGS);
    const scoped =
      currentUser.role === "assistant"
        ? bookings.filter(
            (b) =>
              b.assistant_id === currentUser.id ||
              b.rejected_by_id === currentUser.id ||
              (b.status === "Pending" && b.assistant_id == null)
          )
        : bookings.filter((b) => b.customer_id === currentUser.id);

    const serialized = scoped.map((b) => serializeBookingForRole(b, currentUser.role, users));
    const lines = [
      `Generated for: ${currentUser.full_name} (${currentUser.email})`,
      `Role: ${currentUser.role.toUpperCase()} | Total Records: ${serialized.length}`,
      "-------------------------------------------------------------------------"
    ];
    if (serialized.length === 0) {
      lines.push("No bookings recorded yet.");
    } else {
      serialized.forEach((b) => {
        lines.push(
          `${b.booking_id} | ${b.service_category} | ${b.booking_date} (${b.booking_time}) | ${b.status}`
        );
      });
    }
    return buildMinimalPdfBlob(`SAHAAYA ${currentUser.role.toUpperCase()} Report`, lines);
  }

  window.SahaayaStaticAdapter = {
    handle,
    handlePdfDownload
  };
})();

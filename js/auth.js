/* ==========================================================================
   SAHAAYA — Authentication & Role Validation Script
   Script: js/auth.js
   Connects login.html & register.html to Django REST API endpoints.
   Zero fake users are preloaded; public admin creation is strictly blocked.
   ========================================================================== */

(() => {
  "use strict";

  const DASHBOARD_ROUTES = {
    customer: "customer-dashboard.html",
    assistant: "assistant-dashboard.html",
    admin: "admin-dashboard.html"
  };

  const PUBLIC_ROLES = new Set(["customer", "assistant"]);

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function isValidPhone(phone) {
    const cleaned = phone.replace(/[\s\-().]/g, "");
    return /^\+?\d{10,15}$/.test(cleaned);
  }

  function evaluatePasswordStrength(password) {
    if (!password) {
      return { level: "", text: "Use at least 8 characters with letters and numbers." };
    }

    let score = 0;
    if (password.length >= 8) score += 1;
    if (/[A-Za-z]/.test(password) && /\d/.test(password)) score += 1;
    if (password.length >= 12 || /[^A-Za-z0-9]/.test(password)) score += 1;

    if (score <= 1) return { level: "weak", text: "Password strength: Weak" };
    if (score === 2) return { level: "medium", text: "Password strength: Medium" };
    return { level: "strong", text: "Password strength: Strong" };
  }

  function setFieldError(inputOrGroup, errorId, message) {
    const errorEl = document.getElementById(errorId);
    if (inputOrGroup && inputOrGroup.classList && inputOrGroup.classList.contains("input-rounded")) {
      inputOrGroup.classList.toggle("is-invalid", Boolean(message));
    }
    if (errorEl) {
      errorEl.textContent = message || "";
      errorEl.classList.toggle("visible", Boolean(message));
    }
  }

  function showFormBanner(form, type, message) {
    const banner = form.querySelector(".form-feedback");
    if (!banner) return;
    banner.className = `form-feedback show ${type}`;
    banner.textContent = message;
  }

  function clearFormBanner(form) {
    const banner = form.querySelector(".form-feedback");
    if (!banner) return;
    banner.className = "form-feedback";
    banner.textContent = "";
  }

  function setupPasswordToggles() {
    document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.dataset.togglePassword;
        const input = document.getElementById(targetId);
        if (!input) return;

        const isHidden = input.type === "password";
        input.type = isHidden ? "text" : "password";
        btn.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
        btn.setAttribute("aria-pressed", String(isHidden));
      });
    });
  }

  setupPasswordToggles();

  /* ---------- 1. Login Page Logic (login.html) ---------- */
  const loginForm = document.getElementById("authLoginForm");

  if (loginForm) {
    const roleInput = document.getElementById("loginRole");
    const roleTabs = loginForm.querySelectorAll(".auth-role-tab");
    const submitBtnText = document.getElementById("loginSubmitText");
    const adminNotice = document.getElementById("adminLoginNotice");
    const emailInput = document.getElementById("loginEmail");
    const passwordInput = document.getElementById("loginPassword");

    const ROLE_LABELS = {
      customer: "Sign In as Customer",
      assistant: "Sign In as Personal Assistant",
      admin: "Sign In to Admin Portal"
    };

    function applyLoginRole(role) {
      const normalized = DASHBOARD_ROUTES[role] ? role : "customer";
      roleInput.value = normalized;

      roleTabs.forEach((tab) => {
        const active = tab.dataset.role === normalized;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-pressed", String(active));
      });

      if (submitBtnText) submitBtnText.textContent = ROLE_LABELS[normalized];
      if (adminNotice) adminNotice.classList.toggle("is-hidden", normalized !== "admin");
      clearFormBanner(loginForm);
    }

    roleTabs.forEach((tab) => {
      tab.addEventListener("click", () => applyLoginRole(tab.dataset.role));
    });

    const params = new URLSearchParams(window.location.search);
    const paramRole = (params.get("role") || "").toLowerCase();
    const paramEmail = params.get("email") || "";
    const registeredFlag = params.get("registered");

    applyLoginRole(paramRole && DASHBOARD_ROUTES[paramRole] ? paramRole : "customer");
    if (paramEmail && emailInput) emailInput.value = paramEmail;

    if (registeredFlag === "1") {
      showFormBanner(
        loginForm,
        "success",
        "Registration completed. Sign in with your registered email and password."
      );
    }

    emailInput.addEventListener("input", () => setFieldError(emailInput, "loginEmailError", ""));
    passwordInput.addEventListener("input", () =>
      setFieldError(passwordInput, "loginPasswordError", "")
    );

    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFormBanner(loginForm);

      const role = (roleInput.value || "customer").toLowerCase();
      const email = emailInput.value.trim().toLowerCase();
      const password = passwordInput.value;

      let hasError = false;
      if (!isValidEmail(email)) {
        setFieldError(emailInput, "loginEmailError", "Enter a valid email address.");
        hasError = true;
      } else {
        setFieldError(emailInput, "loginEmailError", "");
      }

      if (!password) {
        setFieldError(
          passwordInput,
          "loginPasswordError",
          "Enter your account password."
        );
        hasError = true;
      } else {
        setFieldError(passwordInput, "loginPasswordError", "");
      }

      if (hasError) return;

      const submitBtn = loginForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const data = await window.SahaayaAPI.request("/api/accounts/login/", {
          method: "POST",
          skipAuth: true,
          body: JSON.stringify({ email, password, role })
        });

        window.SahaayaAPI.setAuthSession(data.token, data.user);
        showFormBanner(
          loginForm,
          "success",
          `Welcome back, ${data.user.full_name}. Redirecting to your dashboard...`
        );

        const targetDashboard =
          data.redirect_to || DASHBOARD_ROUTES[data.user.role] || "index.html";
        window.setTimeout(() => {
          window.location.assign(targetDashboard);
        }, 550);
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        showFormBanner(loginForm, "error", err.message || "Authentication failed.");
      }
    });
  }

  /* ---------- 2. Registration Page Logic (register.html) ---------- */
  const registerForm = document.getElementById("authRegisterForm");

  if (registerForm) {
    const roleInput = document.getElementById("registerRole");
    const roleTabs = registerForm.querySelectorAll(".auth-role-tab");
    const assistantSection = document.getElementById("assistantFields");
    const submitBtnText = document.getElementById("registerSubmitText");

    const fullNameInput = document.getElementById("regFullName");
    const emailInput = document.getElementById("regEmail");
    const phoneInput = document.getElementById("regPhone");
    const locationInput = document.getElementById("regLocation");
    const passwordInput = document.getElementById("regPassword");
    const confirmInput = document.getElementById("regConfirmPassword");
    const experienceSelect = document.getElementById("regExperience");

    const strengthMeter = document.getElementById("passwordStrength");
    const strengthText = document.getElementById("passwordStrengthText");

    function applyRegisterRole(requestedRole) {
      const normalized = (requestedRole || "").toLowerCase();

      if (normalized === "admin") {
        showFormBanner(
          registerForm,
          "error",
          "Administrator accounts cannot be created through public registration. Switched to Customer registration."
        );
      } else {
        clearFormBanner(registerForm);
      }

      const safeRole = PUBLIC_ROLES.has(normalized) ? normalized : "customer";
      roleInput.value = safeRole;

      roleTabs.forEach((tab) => {
        const active = tab.dataset.role === safeRole;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-pressed", String(active));
      });

      const isAssistant = safeRole === "assistant";
      if (assistantSection) assistantSection.classList.toggle("is-hidden", !isAssistant);
      if (experienceSelect) experienceSelect.required = isAssistant;
      if (submitBtnText) {
        submitBtnText.textContent = isAssistant
          ? "Register as Personal Assistant"
          : "Create Customer Account";
      }
    }

    roleTabs.forEach((tab) => {
      tab.addEventListener("click", () => applyRegisterRole(tab.dataset.role));
    });

    const params = new URLSearchParams(window.location.search);
    applyRegisterRole(params.get("role") || "customer");

    if (passwordInput && strengthMeter && strengthText) {
      passwordInput.addEventListener("input", () => {
        const { level, text } = evaluatePasswordStrength(passwordInput.value);
        strengthMeter.dataset.level = level;
        strengthText.textContent = text;
        setFieldError(passwordInput, "regPasswordError", "");
      });
    }

    [
      [fullNameInput, "regFullNameError"],
      [emailInput, "regEmailError"],
      [phoneInput, "regPhoneError"],
      [locationInput, "regLocationError"],
      [confirmInput, "regConfirmError"],
      [experienceSelect, "regExperienceError"]
    ].forEach(([el, errId]) => {
      if (!el) return;
      const eventName = el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(eventName, () => setFieldError(el, errId, ""));
    });

    registerForm.querySelectorAll('input[name="services"]').forEach((cb) => {
      cb.addEventListener("change", () => setFieldError(null, "regServicesError", ""));
    });

    registerForm.querySelectorAll('input[name="availability"]').forEach((cb) => {
      cb.addEventListener("change", () => setFieldError(null, "regAvailabilityError", ""));
    });

    registerForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearFormBanner(registerForm);

      const role = (roleInput.value || "").toLowerCase();
      if (!PUBLIC_ROLES.has(role)) {
        showFormBanner(
          registerForm,
          "error",
          "Public registration is restricted to Customer and Personal Assistant roles."
        );
        return;
      }

      const fullName = fullNameInput.value.trim();
      const email = emailInput.value.trim().toLowerCase();
      const phone = phoneInput.value.trim();
      const location = locationInput.value.trim();
      const password = passwordInput.value;
      const confirmPassword = confirmInput.value;

      let hasError = false;

      if (fullName.length < 2) {
        setFieldError(fullNameInput, "regFullNameError", "Enter your full name (at least 2 characters).");
        hasError = true;
      } else {
        setFieldError(fullNameInput, "regFullNameError", "");
      }

      if (!isValidEmail(email)) {
        setFieldError(emailInput, "regEmailError", "Enter a valid email address.");
        hasError = true;
      } else {
        setFieldError(emailInput, "regEmailError", "");
      }

      if (!isValidPhone(phone)) {
        setFieldError(phoneInput, "regPhoneError", "Enter a valid phone number (10–15 digits).");
        hasError = true;
      } else {
        setFieldError(phoneInput, "regPhoneError", "");
      }

      if (location.length < 2) {
        setFieldError(locationInput, "regLocationError", "Enter your city or neighborhood.");
        hasError = true;
      } else {
        setFieldError(locationInput, "regLocationError", "");
      }

      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setFieldError(
          passwordInput,
          "regPasswordError",
          "Password needs at least 8 characters, including 1 letter and 1 number."
        );
        hasError = true;
      } else {
        setFieldError(passwordInput, "regPasswordError", "");
      }

      if (confirmPassword !== password || !confirmPassword) {
        setFieldError(confirmInput, "regConfirmError", "Passwords do not match.");
        hasError = true;
      } else {
        setFieldError(confirmInput, "regConfirmError", "");
      }

      let services = [];
      let experience = "";
      let availability = [];

      if (role === "assistant") {
        services = Array.from(
          registerForm.querySelectorAll('input[name="services"]:checked')
        ).map((el) => el.value);
        experience = experienceSelect ? experienceSelect.value : "";
        availability = Array.from(
          registerForm.querySelectorAll('input[name="availability"]:checked')
        ).map((el) => el.value);

        if (services.length === 0) {
          setFieldError(null, "regServicesError", "Select at least one service you offer.");
          hasError = true;
        } else {
          setFieldError(null, "regServicesError", "");
        }

        if (!experience) {
          setFieldError(experienceSelect, "regExperienceError", "Select your experience level.");
          hasError = true;
        } else {
          setFieldError(experienceSelect, "regExperienceError", "");
        }

        if (availability.length === 0) {
          setFieldError(null, "regAvailabilityError", "Select at least one availability window.");
          hasError = true;
        } else {
          setFieldError(null, "regAvailabilityError", "");
        }
      }

      if (hasError) return;

      const payload = {
        role,
        full_name: fullName,
        email,
        phone,
        location,
        password
      };
      if (role === "assistant") {
        payload.services = services;
        payload.experience = experience;
        payload.availability = availability;
      }

      const submitBtn = registerForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        await window.SahaayaAPI.request("/api/accounts/register/", {
          method: "POST",
          skipAuth: true,
          body: JSON.stringify(payload)
        });

        showFormBanner(
          registerForm,
          "success",
          "Account registered in SAHAAYA! Redirecting you to the login page..."
        );

        const nextUrl = `login.html?registered=1&role=${encodeURIComponent(role)}&email=${encodeURIComponent(email)}`;
        window.setTimeout(() => {
          window.location.assign(nextUrl);
        }, 800);
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        showFormBanner(registerForm, "error", err.message || "Registration failed.");
      }
    });
  }
})();
